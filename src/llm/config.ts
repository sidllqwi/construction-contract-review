import { existsSync, readFileSync } from "node:fs";
import type { ModelConfig } from "./openai";

/** 读 .env（没有 dotenv 依赖，格式只支持 KEY=VALUE） */
export function loadEnv(path = ".env"): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const value = m[2].replace(/^["']|["']$/g, "");
    if (!process.env[m[1]]) process.env[m[1]] = value;
  }
}

function familyOf(model: string): string {
  // deepseek-v4-pro / deepseek-v4.1-flash → deepseek
  return model.split(/[-.]/)[0];
}

export interface Panel {
  clause: ModelConfig;
  devil: ModelConfig;
  clauseBackup?: ModelConfig;
  devilBackup?: ModelConfig;
}

export function panelConfig(): Panel {
  loadEnv();
  const baseUrl = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;
  if (!baseUrl || !apiKey) throw new Error("缺少 LLM_BASE_URL / LLM_API_KEY（检查 .env）");

  const make = (role: string, model: string): ModelConfig => ({
    role,
    model,
    family: familyOf(model),
    baseUrl,
    apiKey,
  });

  const backup = (role: string, envName: string): ModelConfig | undefined => {
    const model = process.env[envName]?.trim();
    return model ? make(`${role}-backup`, model) : undefined;
  };

  return {
    clause: make("clause", process.env.CLAUSE_MODEL ?? "gpt-6.1-terra"),
    devil: make("devil", process.env.DEVIL_MODEL ?? "gpt-6.1-terra"),
    clauseBackup: backup("clause", "CLAUSE_BACKUP_MODEL"),
    devilBackup: backup("devil", "DEVIL_BACKUP_MODEL"),
  };
}
