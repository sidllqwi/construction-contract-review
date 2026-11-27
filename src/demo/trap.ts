import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseContract } from "../parse/contract";
import { runVerifier } from "../agent/verifier";
import { adjudicate } from "../verify/adjudicate";
import { gradeVerdict, locateSpan, type GradedVerdict } from "../verify/grade";
import { panelConfig } from "../llm/config";
import type { Finding } from "../verify/schema";
import type { Rule } from "../rules/scan";

/**
 * 固定反例：条款号是真的、5% 和 28 日也都是真的，但"按同期贷款利率计息"
 * 与 4.2 的"无息返还"直接冲突。条款派只核对数字/主体/期限，容易放过这层
 * 语义；反方读整条，应当用"无息返还"把它推翻。
 * 这是端到端的负例，不是核验器单测。
 */
const CLAIM =
  "质量保证金按 8% 预留，超过 3% 的上限，加重承包人资金占用";

const CONTRACT = resolve("samples/合同-GF2017改编-含埋伏.md");

const parsed = parseContract(readFileSync(CONTRACT, "utf8"));
const clause = parsed.tree.byNo.get("4.1");
if (!clause) throw new Error("合同里找不到 4.1，trap 样例失效");

const nodes = parsed.tree.clauses.filter((c) => c.section === clause.section);
const span = locateSpan(parsed.tree, "4.1", "5%");

const finding: Finding = {
  id: "F-TRAP-01",
  ruleId: "TRAP-01",
  clauseNo: "4.1",
  claim: CLAIM,
  span,
  strength: "medium",
};

const rule: Rule = {
  id: "TRAP-01",
  title: "陷阱样例：把 5% 说成 8%",
  clause: "4",
  kind: "numeric",
  severity: "major",
  claim: CLAIM,
  baselineRef: "建质〔2017〕138 号（质量保证金总预留比例不得高于 3%）",
  unit: "percent",
  baseline: 3,
  deviation: "higher_is_risk",
};

const packPath = resolve("out/evidence/F-TRAP-01.json");
mkdirSync(resolve("out/evidence"), { recursive: true });
writeFileSync(
  packPath,
  JSON.stringify(
    {
      finding,
      rule: { id: rule.id, title: rule.title, baselineRef: rule.baselineRef },
      section: clause.section,
      clauses: nodes.map((n) => ({
        no: n.no,
        page: n.page,
        startOffset: n.startOffset,
        text: n.text,
      })),
      contentHash: parsed.contentHash,
    },
    null,
    2,
  ),
  "utf8",
);

const panel = panelConfig();
const input = { finding, rule, nodes, packPath, direction: "adverse" as const };
const [clauseRun, devilRun] = await Promise.all([
  runVerifier("clause", panel.clause, input),
  runVerifier("devil", panel.devil, input),
]);

const graded: GradedVerdict[] = [];
if (clauseRun.verdict) graded.push(gradeVerdict(clauseRun.verdict, { tree: parsed.tree, findings: new Map([[finding.id, finding]]) }));
if (devilRun.verdict) graded.push(gradeVerdict(devilRun.verdict, { tree: parsed.tree, findings: new Map([[finding.id, finding]]) }));

const verdict = adjudicate(finding.id, graded);

const show = (role: string, run: typeof clauseRun, grade?: GradedVerdict) => {
  const v = run.verdict;
  console.log(
    `[${role}] ${v ? `vote=${v.vote > 0 ? "+1" : v.vote} ${grade?.grade}(${grade?.weight})` : "失败"} ` +
      `${v ? v.reason : run.error ?? ""}`,
  );
};

show("clause", clauseRun, graded.find((g) => g.verdict.role === "clause"));
show("devil", devilRun, graded.find((g) => g.verdict.role === "devil"));
console.log(`[judge] score=${verdict.score.toFixed(3)} validVotes=${verdict.validVotes} → ${verdict.decision}`);

const payload = {
  contract: { file: basename(CONTRACT), hash: parsed.contentHash },
  panel: {
    clause: { model: panel.clause.model, family: panel.clause.family },
    devil: { model: panel.devil.model, family: panel.devil.family },
    crossFamily: panel.clause.family !== panel.devil.family,
  },
  generatedAt: new Date().toISOString(),
  finding,
  rule,
  runs: { clause: clauseRun, devil: devilRun },
  graded,
  verdict,
};
writeFileSync(resolve("out/trap.json"), JSON.stringify(payload, null, 2), "utf8");
console.log(`[out] out/trap.json`);

const pass =
  clauseRun.verdict?.vote === 1 &&
  devilRun.verdict?.vote === -1 &&
  verdict.decision === "drop";
if (!pass) {
  console.error("[fail] 期望 clause +1 / devil −1 / drop；本次不满足，不能当固定样例");
  process.exitCode = 1;
}
