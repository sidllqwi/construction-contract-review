import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseContract } from "./parse/contract";
import { loadRules, scanContract } from "./rules/scan";

/**
 * 改一个字翻转：把 56 日改成 20 日，同一条规则从"有利"翻成"不利"。
 * 这里只跑规则层（确定性、秒级），真正的投票用：
 *   npm run review -- out/合同-改字-20日.md --only=CLM-01
 */
const source = resolve(process.argv[2] ?? "samples/合同-GF2017改编-含埋伏.md");
const raw = readFileSync(source, "utf8");
const rules = loadRules("rules/base.yaml");

const before = parseContract(raw);
const beforeHits = scanContract(before, rules);

if (!raw.includes("56 日内")) {
  console.error("合同里没有 '56 日内'，无法演示。");
  process.exit(1);
}
const mutatedRaw = raw.replace("56 日内", "20 日内");
const after = parseContract(mutatedRaw);
const afterHits = scanContract(after, rules);

const beforeT10 = beforeHits.find((h) => h.rule.id === "CLM-01");
const afterT10 = afterHits.find((h) => h.rule.id === "CLM-01");

mkdirSync(resolve("out"), { recursive: true });
const mutatedPath = resolve("out/合同-改字-20日.md");
writeFileSync(mutatedPath, mutatedRaw, "utf8");

const row = (label: string, hits: typeof beforeHits, hash: string) => {
  const hit = hits.find((h) => h.rule.id === "CLM-01");
  return `${label}   hash ${hash.slice(0, 12)}  命中 ${hits.length} 条  CLM-01 ${
    hit ? `${hit.direction === "adverse" ? "不利（风险）" : "有利（不投票）"}：${hit.finding.claim}` : "未命中"
  }`;
};

console.log(row("改字前", beforeHits, before.contentHash));
console.log(row("改字后", afterHits, after.contentHash));
console.log(`\n已写出：${mutatedPath}`);
console.log(`看真实投票：npm run review -- out/合同-改字-20日.md --only=CLM-01`);
console.log(`看面板：npm run ui -- out/合同-改字-20日.md`);

if (!beforeT10 || !afterT10) process.exitCode = 1;
