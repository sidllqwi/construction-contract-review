import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { buildReviewArtifacts, makeRunId, type ItemResult } from "./build-run";
import { panelConfig } from "../llm/config";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";
import { loadSources } from "../sources/load";

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const contractPath = resolve(flag("contract") ?? "samples/合同-GF2017改编-含埋伏.md");
const parsed = parseContract(readFileSync(contractPath, "utf8"));

const reviewCandidates = [
  resolve(`out/review-${parsed.contentHash.slice(0, 12)}.json`),
  resolve("out/review.json"),
];
const reviewPath = reviewCandidates.find((p) => existsSync(p));
if (!reviewPath) throw new Error("找不到旧判决 JSON；先跑 npm run review");

const legacy = JSON.parse(readFileSync(reviewPath, "utf8")) as {
  contract: { file: string; hash: string };
  panel: { clause: { model: string; family: string }; devil: { model: string; family: string } };
  generatedAt: string;
  items: ItemResult[];
};

if (legacy.contract.hash !== parsed.contentHash) {
  throw new Error(`旧判决与当前合同不一致：${legacy.contract.hash.slice(0, 12)} vs ${parsed.contentHash.slice(0, 12)}`);
}

const rules = loadRules("rules/base.yaml");
const hits = scanContract(parsed, rules);
const notes = hits.filter((h) => h.direction === "protection");
const panel = panelConfig();
const sources = loadSources();

const runId = makeRunId(legacy.generatedAt, parsed.contentHash);
const runDir = resolve("out/runs", runId);
const evidenceDir = resolve(runDir, "evidence");
mkdirSync(evidenceDir, { recursive: true });
if (existsSync(resolve("out/evidence"))) {
  for (const name of readdirSync(resolve("out/evidence"))) {
    copyFileSync(resolve("out/evidence", name), resolve(evidenceDir, name));
  }
}

const built = buildReviewArtifacts({
  parsed,
  contractFile: basename(contractPath),
  hits,
  notes,
  results: legacy.items,
  panel,
  sources,
  generatedAt: legacy.generatedAt,
  runId,
  evidencePackDir: `out/runs/${runId}/evidence`,
});

for (const [name, value] of [
  ["request", built.request],
  ["plan", built.plan],
  ["run", built.run],
  ["report", built.report],
] as const) {
  writeFileSync(resolve(runDir, `${name}.json`), JSON.stringify(value, null, 2), "utf8");
}

console.log(`已重建 ${runId}`);
console.log(
  `判决：${built.run.stats.adopt} adopt / ${built.run.stats.downgrade} downgrade / ${built.run.stats.drop} drop / ${built.run.stats.hold} hold`,
);
if (built.sourceDowngrades.length) {
  console.log(`因条文锚不足降级：${built.sourceDowngrades.join("、")}`);
}
console.log(`目录：${runDir}`);
