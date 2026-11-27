/**
 * 最小模型客户端：OpenAI 兼容的 /chat/completions。
 * 不用任何 SDK——这一层只负责"把 JSON 送进去、把 JSON 拿回来"，
 * 所以换供应商只改 baseUrl 与 model，不动上层。
 */

export interface ModelConfig {
  /** 供应商内的模型 ID */
  model: string;
  /** 模型家族，用于同家族降权；不同供应商的 gpt-4o 与 gpt-4o-mini 同族 */
  family: string;
  baseUrl: string;
  apiKey: string;
  /** 角色名，只用于日志 */
  role: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatResult {
  content: string;
  reasoning: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  /** 让服务端尽量返回纯 JSON；不支持的供应商会忽略 */
  json?: boolean;
}

export async function chat(
  cfg: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages,
    max_tokens: options.maxTokens ?? 1024,
    temperature: options.temperature ?? 0.2,
  };
  if (options.json) body.response_format = { type: "json_object" };

  let lastError: string = "unknown";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180_000),
      });

      if (!res.ok) {
        lastError = `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`;
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
          continue;
        }
        throw new Error(`[${cfg.role}] ${lastError}`);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
        usage?: ChatResult["usage"];
      };
      const message = json.choices?.[0]?.message ?? {};
      const content = message.content ?? "";
      if (content.trim() === "") {
        // 推理型模型可能把预算全用在 reasoning 上，翻倍重试
        lastError = "模型返回空内容（推理占满了 max_tokens）";
        body.max_tokens = Math.min((body.max_tokens as number) * 2, 8192);
        if (attempt < 2) continue;
        throw new Error(`[${cfg.role}] ${lastError}`);
      }
      return {
        content,
        reasoning: message.reasoning_content ?? "",
        usage: json.usage,
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt === 2) throw new Error(`[${cfg.role}] ${lastError}`);
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw new Error(`[${cfg.role}] ${lastError}`);
}

/** 从模型输出里抠出 JSON；容忍 ```json 围栏和前后废话 */
export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : text).trim();
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error(`模型输出里没有 JSON：${text.slice(0, 200)}`);
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\") {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === open) depth += 1;
    if (ch === close) {
      depth -= 1;
      if (depth === 0) return JSON.parse(candidate.slice(start, i + 1)) as T;
    }
  }
  throw new Error(`JSON 不闭合：${text.slice(0, 200)}`);
}
