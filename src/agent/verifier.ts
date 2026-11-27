import { Agent, type AgentMessage, type AgentTool } from "@mariozechner/pi-agent-core";
import { Type } from "typebox";
import { extractJson, type ModelConfig } from "../llm/openai";
import type { ClauseNode } from "../verify/grade";
import { Verdict, type Finding } from "../verify/schema";
import type { Rule } from "../rules/scan";
import { toPiModel } from "./model";

export interface VerifierInput {
  finding: Finding;
  rule: Rule;
  /** 这个 verifier 唯一能访问的条款组（同一条款章节下的所有子条），按顺序 */
  nodes: ClauseNode[];
  /** 证据包文件的落盘路径，写进提示词便于追溯 */
  packPath: string;
  /** 规则判定的方向：不利 = 这是风险；有利 = 反向条款，不构成风险 */
  direction: "adverse" | "protection";
}

export interface VerifierRun {
  verdict: Verdict | null;
  /** 实际发送给该角色的提示词；用于证据包重放，不含 API key */
  prompt: string;
  /** 模型最后一次原始文本输出；失败时可能是空字符串 */
  raw: string;
  error?: string;
  attempts: number;
}

const sectionLabel = (nodes: ClauseNode[]) => nodes[0]?.section ?? `第${nodes[0]?.no ?? "?"}条`;

/** 工具只覆盖本条章节；不共享任何模块级注册表 */
const SECTION_LABEL = (nodes: ClauseNode[]) => nodes[0]?.section ?? `第${nodes[0]?.no ?? "?"}条`;

const ClauseParams = Type.Object({ no: Type.String() });
const LocateParams = Type.Object({ quote: Type.String() });

/** 工具只覆盖本条章节；不共享任何模块级注册表 */
function makeClauseTool(nodes: ClauseNode[]): AgentTool<typeof ClauseParams> {
  const parameters = ClauseParams;
  return {
    label: `读 ${sectionLabel(nodes)}`,
    name: "get_clause",
    description: `读取 ${sectionLabel(nodes)} 下某一条的原文，例如 ${nodes[0]?.no}。你无权访问其他章节。`,
    parameters,
    execute: async (_id, params) => {
      const node = nodes.find((n) => n.no === params.no);
      if (!node) throw new Error(`无权访问第 ${params.no} 条；你只能读 ${sectionLabel(nodes)}`);
      return {
        content: [
          {
            type: "text" as const,
            text: `第 ${node.no} 条（第 ${node.page} 页，条款起始偏移 ${node.startOffset}）\n${node.text}`,
          },
        ],
        details: {},
      };
    },
  };
}

/** 让模型只负责"选哪句话"，偏移交给工具算——数偏移不是语言模型该干的活 */
function makeLocateTool(nodes: ClauseNode[]): AgentTool<typeof LocateParams> {
  const parameters = LocateParams;
  return {
    label: "定位引文",
    name: "locate_quote",
    description: `在 ${sectionLabel(nodes)} 中定位一段引文，返回页码与精确偏移。引文必须逐字来自原文。`,
    parameters,
    execute: async (_id, params) => {
      const quote = params.quote;
      for (const node of nodes) {
        const index = node.text.indexOf(quote);
        if (index >= 0) {
          const startOffset = node.startOffset + index;
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  clauseNo: node.no,
                  page: node.page,
                  startOffset,
                  endOffset: startOffset + quote.length,
                  quote,
                }),
              },
            ],
            details: {},
          };
        }
      }
      throw new Error("原文中没有这段文字，不能引用它");
    },
  };
}

function lastText(messages: AgentMessage[]): string {
  const last = messages.at(-1) as
    | { role?: string; content?: Array<{ type: string; text?: string }> }
    | undefined;
  if (!last || last.role !== "assistant" || !Array.isArray(last.content)) return "";
  return last.content
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n")
    .trim();
}

const COMMON_RULES = `你要输出一个 JSON，且只输出 JSON：
{"vote": 1 | -1 | 0,
 "evidence": {"kind":"span","page":number,"startOffset":number,"endOffset":number,"quote":string}
           | {"kind":"clause_only","clauseNo":string}
           | null,
 "reason": string}

证据规则（按可信度从高到低）：
- span：先用 locate_quote 定位引文，把工具返回的 page / startOffset / endOffset / quote 原样填进去。不要自己数偏移。
- clause_only：只给条款号，证明条款存在，但证明不了内容。
- null：没有任何证据，只能投 0。
不许编造引文，不许编造偏移。`;

const SYSTEM: Record<"clause" | "devil", string> = {
  clause: `你是合同引用核对员。你只核对一条引文是否能在指定条款里逐字定位。
【vote 含义】+1 = 引文与原文一致；-1 = 引文无法定位、条款号不存在、或页码/偏移对不上；0 = 没有给出引文。
不要判断这条主张是否成立、是否构成风险、原文是否漏写条件——那些都不是你的工作。
先调用 locate_quote 定位引文，再下结论。${COMMON_RULES}`,
  devil: `你是反方。你的任务是尽力推翻这条主张，但只能用原文推翻。
【vote 含义】+1 = 主张成立（你推翻不了它）；-1 = 主张被原文否定；0 = 看不出来。
先看【方向】：
- 方向=不利：这条主张说"合同对承包人不利"。你要找原文证明它其实不构成风险（比如责任其实由发包人承担、期限其实更宽松、数字与主张不符）。
- 方向=有利：这条主张说"这条款对承包人有利、不是风险"。你要找原文证明它其实是个风险（比如看似放宽、实则另有陷阱）。
  注意：仅仅"与示范文本不同"不构成推翻理由——示范文本不是强制标准。你必须指出条款文字本身对承包人不利的具体机制，否则投 0。
- 推翻不了就投 0，不要为了反对而反对；若你确认主张成立，投 1。
先调用 get_clause 读原文，再下结论。${COMMON_RULES}`,
};

function buildPrompt(role: "clause" | "devil", input: VerifierInput): string {
  const { finding, nodes, packPath } = input;
  const section = sectionLabel(nodes);
  const text = nodes
    .map((n) => `[${n.no}]（起始偏移 ${n.startOffset}，第 ${n.page} 页）\n${n.text}`)
    .join("\n\n");

  if (role === "clause") {
    // 条款派只拿引用，不拿主张：否则模型会顺手把"主张是否成立"也判了，
    // 变成和反方重复的第二张语义票。
    const quote = finding.span?.quote ?? "";
    return `【待核验引用】${finding.id}
【涉及条款】${section}
【引文】${quote || "（本条没有提供引文）"}
【声称位置】${finding.span ? `第 ${finding.span.page} 页，偏移 ${finding.span.startOffset}-${finding.span.endOffset}` : "未提供"}
【证据包】${packPath}

【条款原文】
${text}

请核对引文能否在原文中逐字定位，然后按要求输出 JSON。`;
  }

  return `【待核验条目】${finding.id}
【方向】${input.direction === "adverse" ? "不利（主张：这是风险）" : "有利（主张：这不是风险，反而对承包人有利）"}
【风险主张】${finding.claim}
【规则】${input.rule.id} — ${input.rule.title}
【规则依据】${input.rule.baselineRef}
【涉及条款】${section}（本组共 ${nodes.length} 条）
【证据包】${packPath}

【条款原文】
${text}

请核对后按要求输出 JSON。`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 通道限流时退避更久；其他失败短暂退避，避免立刻重试再次撞墙。 */
function retryDelay(error: string | undefined, attempt: number): number {
  if (/429|rate.?limit|too many/i.test(error ?? "")) return 3000 * attempt;
  return 500 * attempt;
}

export async function runVerifier(
  role: "clause" | "devil",
  cfg: ModelConfig,
  input: VerifierInput,
): Promise<VerifierRun> {
  const prompt = buildPrompt(role, input);
  let attempts = 0;
  let lastRaw = "";
  let lastError: string | undefined;

  for (let i = 0; i < 3; i += 1) {
    attempts += 1;
    try {
      const agent = new Agent({
        initialState: {
          systemPrompt: SYSTEM[role],
          model: toPiModel(cfg),
          thinkingLevel: "off",
          tools: [makeClauseTool(input.nodes), makeLocateTool(input.nodes)],
        },
        getApiKey: async () => cfg.apiKey,
      });

      await agent.prompt(prompt);

      const text = lastText(agent.state.messages);
      lastRaw = text;
      if (!text) throw new Error("模型没有输出文本");

      const parsed = extractJson<Record<string, unknown>>(text);
      const verdict = Verdict.parse({
        ...parsed,
        findingId: input.finding.id,
        role,
        modelFamily: cfg.family,
      });
      return { verdict, prompt, raw: text, attempts };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (i < 2) await sleep(retryDelay(lastError, i + 1));
    }
  }

  return { verdict: null, prompt, raw: lastRaw, error: lastError, attempts };
}
