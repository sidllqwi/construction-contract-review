import type { Model } from "@mariozechner/pi-ai";
import type { ModelConfig } from "../llm/openai";

/** 把一个 OpenAI 兼容的配置翻译成 pi-ai 的 Model；provider 只是标签，真正决定协议的是 api */
export function toPiModel(cfg: ModelConfig): Model<"openai-completions"> {
  return {
    id: cfg.model,
    name: cfg.model,
    api: "openai-completions",
    provider: cfg.family,
    baseUrl: cfg.baseUrl,
    reasoning: true,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 4096,
  };
}
