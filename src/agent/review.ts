import { mkdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";
import { adjudicate } from "../verify/adjudicate";
import { gradeVerdict, type GradedVerdict } from "../verify/grade";
import { panelConfig } from "../llm/config";
import { loadSources } from "../sources/load";
import { buildReviewArtifacts, makeRunId, type ItemResult } from "./build-run";
import { buildEvidenceRecord } from "./evidence-record";
import { mapLimit, reviewConcurrency } from "./concurrency";
import { failProgress, updateProgress } from "./progress";
import { runVerifier } from "./verifier";
import { readPlan } from "./plan-store";
import type { ReviewPlan, ReviewRequest } from "../contracts/review";

const onFatal = (error: unknown) => {
  failProgress(error);
  process.exit(1);
};
process.on("uncaughtException", onFatal);
process.on("unhandledRejection", onFatal);

const startedAt = new Date().toISOString();
updateProgress({
  status: "running",
  stage: "parsing",
  message: "解析合同",
  total: 0,
  done: 0,
  errors: [],
  runId: undefined,
  startedAt,
});

const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const contractPath = resolve(positional[0] ?? "samples/合同-GF2017改编-含埋伏.md");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",");

const parsed = parseContract(readFileSync(contractPath, "utf8"));
const planId = process.argv.find((a) => a.startsWith("--planId="))?.slice("--planId=".length);
let confirmedPlan: ReviewPlan | undefined;
let confirmedRequest: ReviewRequest | undefined;
if (planId) {
  const record = readPlan(planId);
  if (record.contractHash !== parsed.contentHash) {
    throw new Error("计划对应的合同 hash 与当前合同不一致；拒绝启动模型");
  }
  confirmedPlan = record.plan;
  confirmedRequest = record.request;
}
const rules = loadRules("rules/base.yaml");
const scannedHits = scanContract(parsed, rules).filter((h) => (only ? only.includes(h.rule.id) : true));
/** 计划确认后只允许跑计划里勾选的方向；保护性条款仍保留为不投票说明。 */
const planRuleIds = confirmedPlan
  ? new Set(confirmedPlan.rulePacks.flatMap((pack) => pack.rules))
  : null;
const allHits = scannedHits.filter(
  (h) => !planRuleIds || h.direction === "protection" || planRuleIds.has(h.rule.id),
);
/** 反向条款（规则判定有利）不是风险主张，不进入投票；它只用来证明"偏离≠不利" */
const notes = allHits.filter((h) => h.direction === "protection");
const hits = allHits.filter((h) => h.direction === "adverse");
updateProgress({
  status: "running",
  stage: "scanning",
  message: `规则扫描：命中 ${allHits.length} 条`,
  total: 0,
  done: 0,
});
const panel = panelConfig();

const outDir = resolve("out");
const generatedAt = new Date().toISOString();
const runId = makeRunId(generatedAt, parsed.contentHash);
const runDir = resolve(outDir, "runs", runId);
const evidenceDir = resolve(runDir, "evidence");
mkdirSync(evidenceDir, { recursive: true });
const sources = loadSources();
updateProgress({
  status: "running",
  stage: "planning",
  message: "加载规则并生成审查计划",
  runId,
  total: hits.length,
  done: 0,
});

const findingsMap = new Map(hits.map((h) => [h.finding.id, h.finding]));

const results: ItemResult[] = [];
let completed = 0;
updateProgress({
  status: "running",
  stage: "reviewing",
  message: `双票核验 0/${hits.length}`,
  total: hits.length,
  done: 0,
  errors: [],
});

await mapLimit(hits, reviewConcurrency(), async (hit) => {
      const finding = hit.finding;
      const clause = parsed.tree.byNo.get(finding.clauseNo ?? "")!;
      const nodes = parsed.tree.clauses.filter((c) => c.section === clause.section);
      const packPath = resolve(evidenceDir, `${finding.id}.json`);
      const evidenceBase = {
        finding,
        rule: { id: hit.rule.id, title: hit.rule.title, baselineRef: hit.rule.baselineRef },
        section: clause.section,
        clauses: nodes.map((n) => ({
          no: n.no,
          page: n.page,
          startOffset: n.startOffset,
          text: n.text,
        })),
        contentHash: parsed.contentHash,
      };
      // 先写轻量骨架，让 verifier 的提示词里有可追溯的包路径；投票结束后再补全 prompts/raw/graded。
      writeFileSync(packPath, JSON.stringify(evidenceBase, null, 2), "utf8");

      const [clauseRun, devilRun] = await Promise.all([
        runVerifier("clause", panel.clause, { finding, rule: hit.rule, nodes, packPath, direction: hit.direction }),
        runVerifier("devil", panel.devil, { finding, rule: hit.rule, nodes, packPath, direction: hit.direction }),
      ]);

      const graded: GradedVerdict[] = [];
      const errors: string[] = [];
      for (const run of [clauseRun, devilRun]) {
        if (run.verdict) {
          const gradedVote = gradeVerdict(run.verdict, { tree: parsed.tree, findings: findingsMap });
          graded.push(gradedVote);
          if (gradedVote.grade === "D") {
            const roleLabel = run.verdict.role === "clause" ? "条款派" : "反方";
            errors.push(`${roleLabel}证据等级 D：${gradedVote.detail}；该票按 0 计`);
          }
        } else {
          errors.push(run.error ?? "验证器失败");
        }
      }

      const verdict = adjudicate(finding.id, graded);
      const clauseVerdict = graded.find((g) => g.verdict.role === "clause");
      const devilVerdict = graded.find((g) => g.verdict.role === "devil");

      // 证据包不只留结论：提示词、模型原文、确定性分级都落盘，便于事后重放和审计。
      writeFileSync(
        packPath,
        JSON.stringify(
          buildEvidenceRecord({
            base: evidenceBase,
            clause: clauseRun,
            devil: devilRun,
            graded,
          }),
          null,
          2,
        ),
        "utf8",
      );

      results.push({
        findingId: finding.id,
        ruleId: hit.rule.id,
        claim: finding.claim,
        clauseNo: finding.clauseNo ?? "",
        direction: hit.direction,
        clauseVote: clauseVerdict
          ? {
              vote: clauseVerdict.verdict.vote,
              grade: clauseVerdict.grade,
              weight: clauseVerdict.weight,
              evidence: clauseVerdict.verdict.evidence,
              reason: clauseVerdict.verdict.reason,
            }
          : undefined,
        devilVote: devilVerdict
          ? {
              vote: devilVerdict.verdict.vote,
              grade: devilVerdict.grade,
              weight: devilVerdict.weight,
              evidence: devilVerdict.verdict.evidence,
              reason: devilVerdict.verdict.reason,
            }
          : undefined,
        score: verdict.validVotes > 0 ? Number(verdict.score.toFixed(3)) : null,
        decision: verdict.decision,
        hallucinations: verdict.hallucinationCount,
        errors,
      });
      completed += 1;
      updateProgress({
        status: "running",
        stage: "reviewing",
        message: `双票核验 ${completed}/${hits.length}`,
        done: completed,
        errors: results.flatMap((r) => r.errors).slice(0, 8),
      });
});

results.sort((a, b) => a.ruleId.localeCompare(b.ruleId));

const finishedAt = new Date().toISOString();
const durationSec = Math.max(0, Math.round((Date.now() - new Date(startedAt).getTime()) / 1000));

updateProgress({
  status: "running",
  stage: "judging",
  message: "加权判决与条文锚核验",
  done: hits.length,
});

const built = buildReviewArtifacts({
  parsed,
  contractFile: basename(contractPath),
  hits,
  notes,
  results,
  panel,
  sources,
  generatedAt,
  finishedAt,
  durationSec,
  runId,
  planId,
  plan: confirmedPlan,
  request: confirmedRequest,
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

updateProgress({
  status: "succeeded",
  stage: "done",
  message: `完成：${built.run.stats.adopt} adopt / ${built.run.stats.downgrade} downgrade / ${built.run.stats.drop} drop`,
  done: hits.length,
  errors: results.flatMap((r) => r.errors).slice(0, 8),
});

const runItemById = new Map(built.run.items.map((i) => [i.id, i]));
const legacyItems = results.map((item) => {
  const runItem = runItemById.get(item.findingId);
  return {
    ...item,
    decision: runItem?.review.decision ?? item.decision,
    score: runItem?.review.score ?? item.score,
    sourceCitations: runItem?.sourceCitations ?? [],
  };
});

const payload = {
  contract: { file: basename(contractPath), hash: parsed.contentHash },
  panel: {
    clause: { model: panel.clause.model, family: panel.clause.family },
    devil: { model: panel.devil.model, family: panel.devil.family },
    crossFamily: panel.clause.family !== panel.devil.family,
  },
  generatedAt,
  runId,
  items: legacyItems,
  notes: [
    ...notes.map((h) => ({
      findingId: h.finding.id,
      ruleId: h.rule.id,
      claim: h.finding.claim,
      note: "规则判定为有利（反向条款），不进入投票。偏离示范文本不等于不利。",
    })),
    ...built.sourceDowngrades.map((findingId) => ({
      findingId,
      ruleId: runItemById.get(findingId)?.ruleId ?? "",
      claim: runItemById.get(findingId)?.claim ?? "",
      note: "条文锚不足：可能没有条文锚，或只有 industry 级司法实践/行业依据，adopt 已降级为 downgrade。",
    })),
  ],
};
writeFileSync(resolve(outDir, "review.json"), JSON.stringify(payload, null, 2), "utf8");
// 同一份合同的专属副本：改字后的合同 hash 不同，不会覆盖原合同的判决
writeFileSync(
  resolve(outDir, `review-${parsed.contentHash.slice(0, 12)}.json`),
  JSON.stringify(payload, null, 2),
  "utf8",
);

console.log(`合同 ${basename(contractPath)} · 内容 hash ${parsed.contentHash.slice(0, 12)}`);
console.log(
  `面板：条款派 ${panel.clause.model} / 反方 ${panel.devil.model}` +
    `（跨家族：${panel.clause.family !== panel.devil.family ? "是" : "否——同族双实例，独立性只来自上下文与提示词隔离"}）\n`,
);

for (const item of results) {
  const final = runItemById.get(item.findingId);
  const cv = item.clauseVote ? `${item.clauseVote.vote > 0 ? "+1" : item.clauseVote.vote} ${item.clauseVote.grade}(${item.clauseVote.weight})` : "失败";
  const dv = item.devilVote ? `${item.devilVote.vote > 0 ? "+1" : item.devilVote.vote} ${item.devilVote.grade}(${item.devilVote.weight})` : "失败";
  console.log(
    `${item.findingId.padEnd(12)} 条款派 ${cv.padEnd(12)} 反方 ${dv.padEnd(12)} → 得分 ${String(item.score ?? "-").padEnd(6)} ${final?.review.decision ?? item.decision}` +
      `${built.sourceDowngrades.includes(item.findingId) ? "（条文锚不足，已降级）" : ""}`,
  );
  if (item.errors.length) console.log(`   错误：${item.errors.join(" / ")}`);
}

console.log(
  `\n判决分布：${built.run.stats.adopt} adopt · ${built.run.stats.downgrade} downgrade · ${built.run.stats.drop} drop · ${built.run.stats.hold} hold`,
);
if (built.sourceDowngrades.length) {
  console.log(`条文锚不足降级：${built.sourceDowngrades.join("、")}`);
}
if (notes.length) {
  console.log(`另有 ${notes.length} 条反向条款不进入投票：${notes.map((n) => n.rule.id).join("、")}（规则判定有利，偏离≠不利）`);
}
console.log(`幻觉票（D 级）：${built.run.stats.hallucinations} 张`);
console.log(`Run：${runId} · 明细：out/runs/${runId}/run.json · 证据包：out/runs/${runId}/evidence/`);
