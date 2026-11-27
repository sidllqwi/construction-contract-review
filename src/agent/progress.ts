import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type ProgressStage =
  | "starting"
  | "parsing"
  | "scanning"
  | "planning"
  | "reviewing"
  | "judging"
  | "done"
  | "failed";

export interface ProgressState {
  status: "running" | "succeeded" | "failed";
  stage: ProgressStage;
  message: string;
  total: number;
  done: number;
  errors: string[];
  runId?: string;
  startedAt: string;
  updatedAt: string;
}

const GLOBAL_PATH = resolve("out/progress.json");

export function readProgress(): ProgressState | null {
  if (!existsSync(GLOBAL_PATH)) return null;
  try {
    return JSON.parse(readFileSync(GLOBAL_PATH, "utf8")) as ProgressState;
  } catch {
    return null;
  }
}

export function writeProgress(next: ProgressState): void {
  mkdirSync(resolve("out"), { recursive: true });
  writeFileSync(GLOBAL_PATH, JSON.stringify(next, null, 2), "utf8");
  if (next.runId) {
    const runDir = resolve("out/runs", next.runId);
    if (existsSync(runDir)) {
      writeFileSync(resolve(runDir, "progress.json"), JSON.stringify(next, null, 2), "utf8");
    }
  }
}

export function updateProgress(patch: Partial<ProgressState> & { message?: string }): ProgressState {
  const now = new Date().toISOString();
  const previous = readProgress();
  const next: ProgressState = {
    status: "running",
    stage: "starting",
    message: "准备中",
    total: 0,
    done: 0,
    errors: [],
    startedAt: now,
    ...previous,
    ...patch,
    updatedAt: now,
  };
  writeProgress(next);
  return next;
}

export function failProgress(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  updateProgress({ status: "failed", stage: "failed", message });
}
