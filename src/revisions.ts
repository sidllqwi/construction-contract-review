import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseContract } from "./parse/contract";
import { ReviewRun, type RevisionSuggestion } from "./contracts/review";
import { buildRevisionSuggestions, REVISION_MODEL } from "./agent/revisions";

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const contractPath = resolve(flag("contract") ?? "samples/合同-GF2017改编-含埋伏.md");
const parsed = parseContract(readFileSync(contractPath, "utf8"));
const requestedRun = flag("run");
const runsRoot = resolve("out/runs");

if (!existsSync(runsRoot)) throw new Error("找不到 out/runs；先跑一次审查或重建");

const candidates: Array<{ runDir: string; run: ReviewRun }> = [];
for (const name of readdirSync(runsRoot)) {
  if (!name.startsWith("RUN-")) continue;
  const runDir = resolve(runsRoot, name);
  const runPath = resolve(runDir, "run.json");
  if (!existsSync(runPath)) continue;
  try {
    const run = ReviewRun.parse(JSON.parse(readFileSync(runPath, "utf8")));
    if (run.contractHash !== parsed.contentHash || run.status !== "succeeded") continue;
    if (requestedRun && run.runId !== requestedRun) continue;
    candidates.push({ runDir, run });
  } catch {
    continue;
  }
}

candidates.sort((a, b) => {
  const byTime = (b.run.finishedAt ?? b.run.startedAt).localeCompare(a.run.finishedAt ?? a.run.startedAt);
  return byTime !== 0 ? byTime : b.run.runId.localeCompare(a.run.runId);
});
const selected = candidates[0];
if (!selected) throw new Error("没有找到该合同成功的 run；先跑一次审查");

const suggestions: RevisionSuggestion[] = buildRevisionSuggestions(selected.run.items);
const output = {
  version: 1,
  runId: selected.run.runId,
  contractHash: parsed.contentHash,
  contractFile: basename(contractPath),
  generatedAt: new Date().toISOString(),
  model: REVISION_MODEL,
  note: "方向级建议：不改写完整条款，不替代律师或合同谈判；每条都必须人工复核。",
  suggestions,
};
mkdirSync(selected.runDir, { recursive: true });
const outPath = resolve(selected.runDir, "revisions.json");
writeFileSync(outPath, JSON.stringify(output, null, 2), "utf8");

console.log(`已生成 ${outPath}`);
console.log(`run ${selected.run.runId} · adopt ${selected.run.stats.adopt} 条 · 方向级建议 ${suggestions.length} 条`);
if (suggestions.length !== selected.run.stats.adopt) {
  console.log(`注意：有 ${selected.run.stats.adopt - suggestions.length} 条 adopt 没有生成建议（通常是缺少条文锚或模板）。`);
}
