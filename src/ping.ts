import { panelConfig } from "./llm/config";
import { chat, extractJson } from "./llm/openai";

const panel = panelConfig();

console.log("[rules] 10 条规则（base.yaml，无模型调用）");

for (const cfg of [panel.clause, panel.devil]) {
  const started = Date.now();
  try {
    const result = await chat(
      cfg,
      [
        { role: "system", content: "你只输出 JSON，不要解释。" },
        {
          role: "user",
          content: '输出一个 JSON：{"ok":true,"echo":"<把这句话原样放进来：证据必须能指回原文>"}',
        },
      ],
      { maxTokens: 800, json: true },
    );
    const parsed = extractJson<{ ok: boolean; echo: string }>(result.content);
    console.log(
      `[${cfg.role}] ${cfg.model} (${cfg.family}) ${Date.now() - started}ms ok=${parsed.ok} usage=${JSON.stringify(result.usage)}`,
    );
  } catch (error) {
    console.log(`[${cfg.role}] ${cfg.model} 失败：${error instanceof Error ? error.message : error}`);
  }
}
