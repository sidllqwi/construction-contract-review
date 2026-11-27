import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseContract } from "./parse/contract";
import { loadRules, scanContract } from "./rules/scan";
import { gradeVerdict } from "./verify/grade";

const contractPath = resolve(process.argv[2] ?? "samples/合同-GF2017改编-含埋伏.md");
const rulesPath = resolve(process.argv[3] ?? "rules/base.yaml");

const raw = readFileSync(contractPath, "utf8");
const parsed = parseContract(raw);
const rules = loadRules(rulesPath);
const hits = scanContract(parsed, rules);

const DIRECTION_LABEL = { adverse: "不利", protection: "有利" } as const;
const SEVERITY_LABEL = { critical: "严重", major: "重要", minor: "提示" } as const;

console.log(`合同：${contractPath}`);
console.log(
  `解析：${parsed.tree.clauses.length} 条 · ${parsed.pages.length} 页 · 内容 hash ${parsed.contentHash.slice(0, 12)}`,
);
console.log(`规则：${rules.length} 条 · 命中 ${hits.length} 条\n`);

let spanOk = 0;
for (const [i, hit] of hits.entries()) {
  const { finding, rule, direction } = hit;
  const span = finding.span!;
  const exact = raw.slice(span.startOffset, span.endOffset) === span.quote;
  if (exact) spanOk += 1;

  // 同一份证据走一遍核验器：规则产出的 span 必须自证为 A 级
  const graded = gradeVerdict(
    {
      findingId: finding.id,
      role: "clause",
      modelFamily: "rule-engine",
      vote: 1,
      evidence: { kind: "span", ...span },
      reason: "规则引擎自检",
    },
    { tree: parsed.tree, findings: new Map([[finding.id, finding]]) },
  );

  console.log(
    `${i + 1}. ${rule.id}  [${DIRECTION_LABEL[direction]} · ${SEVERITY_LABEL[rule.severity]}]  第 ${finding.clauseNo} 条（第 ${span.page} 页）  ${graded.grade} 级`,
  );
  console.log(`   命中：${span.quote.replace(/\n/g, " ")}`);
  console.log(`   判断：${finding.claim}`);
  console.log(`   依据：${rule.baselineRef}`);
  console.log(`   位置：offset ${span.startOffset}–${span.endOffset}${exact ? "" : "  ⚠ 切片与原文不符"}\n`);
}

const adverse = hits.filter((h) => h.direction === "adverse").length;
const protection = hits.length - adverse;

console.log(`证据自检：${spanOk}/${hits.length} 条 span 可逐字切回原文`);
console.log(`方向分布：不利 ${adverse} 条 · 有利 ${protection} 条`);
console.log(`覆盖率：${hits.length}/${rules.length} 条规则命中`);

if (spanOk !== hits.length) process.exitCode = 1;
