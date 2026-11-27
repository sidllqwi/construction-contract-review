import { assertContractAnchor, ReviewFinding, ReviewPlan, ReviewReport, ReviewRequest, ReviewRun, ReviewVote, type ReviewFinding as ReviewFindingType, type SourceCitation } from "../contracts/review";
import type { ParsedContract } from "../parse/contract";
import type { RuleHit } from "../rules/scan";
import { citationsForRule } from "../sources/citations";
import { sourceIndex, type LoadedSources } from "../sources/load";
import type { Panel } from "../llm/config";
import { buildReviewPlan, buildReviewRequest } from "./plan";
import { DEFAULT_FOCUS } from "./focus";

export interface RawVote {
  vote: number;
  grade: string;
  weight: number;
  evidence: unknown;
  reason: string;
}

/** review.ts 的单条结果；字段与旧 out/review*.json 保持兼容，便于 rebuild 复用缓存 */
export interface ItemResult {
  findingId: string;
  ruleId: string;
  claim: string;
  clauseNo: string;
  direction: "adverse" | "protection";
  clauseVote?: RawVote;
  devilVote?: RawVote;
  score: number | null;
  decision: string;
  hallucinations: number;
  errors: string[];
}

export interface BuildInput {
  parsed: ParsedContract;
  contractFile: string;
  hits: RuleHit[];
  notes: RuleHit[];
  results: ItemResult[];
  panel: Panel;
  sources: LoadedSources;
  generatedAt: string;
  finishedAt?: string;
  runId?: string;
  evidencePackDir: string;
  promptTokens?: number;
  durationSec?: number;
  sku?: "risk_list" | "revision_advice";
  /** 确认过的计划；传入时必须与合同 hash/requestId 一致 */
  plan?: ReviewPlan;
  request?: ReviewRequest;
  planId?: string;
}

export interface BuiltArtifacts {
  runId: string;
  request: ReturnType<typeof ReviewRequest.parse>;
  plan: ReturnType<typeof ReviewPlan.parse>;
  run: ReturnType<typeof ReviewRun.parse>;
  report: ReturnType<typeof ReviewReport.parse>;
  sourceDowngrades: string[];
}

export function makeRunId(generatedAt: string, contractHash: string): string {
  const stamp = new Date(generatedAt)
    .toISOString()
    .replace(/\.\d{3}Z$/, "")
    .replace(/[-:T]/g, "")
    .slice(0, 14);
  return `RUN-${stamp}-${contractHash.slice(0, 8)}`;
}

function toVote(
  role: "clause" | "devil",
  raw: RawVote | undefined,
  model: { model: string; family: string },
): ReturnType<typeof ReviewVote.parse> | null {
  if (!raw) return null;
  const parsed = ReviewVote.safeParse({
    role,
    model: model.model,
    family: model.family,
    vote: raw.vote,
    grade: raw.grade,
    weight: raw.weight,
    reason: raw.reason,
    evidence: raw.evidence ?? null,
  });
  return parsed.success ? parsed.data : null;
}

function defaultDecisionReason(item: ItemResult, decision = item.decision): string {
  const score = item.score ?? 0;
  const valid = [item.clauseVote, item.devilVote].filter((v) => v && v.weight > 0).length;
  if (decision === "adopt") return `加权得分 ${score.toFixed(3)} ≥ 0.6，且合同锚、条文锚齐全`;
  if (decision === "downgrade") return `加权得分 ${score.toFixed(3)} 落在 [0.2, 0.6)，降级为待人工确认`;
  if (decision === "drop") return `加权得分 ${score.toFixed(3)} < 0.2，丢弃`;
  if (decision === "hold") return `有效票 ${valid} 张，不足 2 张，挂起`;
  return item.errors.length ? `验证器失败：${item.errors.join(" / ")}` : "未形成判决";
}

/** 用票和得分重算基础判决；旧 JSON 的 decision 只是缓存，条文锚变化后要能重判 */
function baseDecision(item: ItemResult): ReviewFindingType["review"]["decision"] {
  const valid = [item.clauseVote, item.devilVote].filter((v) => v && v.weight > 0).length;
  if (valid < 2) return "hold";
  const score = item.score ?? 0;
  if (score >= 0.6) return "adopt";
  if (score >= 0.2) return "downgrade";
  return "drop";
}

export function buildReviewArtifacts(input: BuildInput): BuiltArtifacts {
  const { parsed, hits, notes, results, panel, sources } = input;
  const generatedAt = input.generatedAt;
  const finishedAt = input.finishedAt ?? generatedAt;
  const runId = input.runId ?? makeRunId(generatedAt, parsed.contentHash);
  const findingById = new Map(hits.map((h) => [h.finding.id, h]));
  const sourceDowngrades: string[] = [];

  const items: ReviewFindingType[] = results.map((item) => {
    const hit = findingById.get(item.findingId);
    if (!hit) throw new Error(`结果 ${item.findingId} 找不到对应的规则命中`);
    const span = hit.finding.span;
    if (!span) throw new Error(`${item.findingId} 没有合同 span，不能进入 ReviewRun`);

    const contractAnchor = {
      clauseNo: hit.finding.clauseNo ?? item.clauseNo,
      page: span.page,
      startOffset: span.startOffset,
      endOffset: span.endOffset,
      quote: span.quote,
    };
    assertContractAnchor(contractAnchor, parsed.raw);

    const sourceCitations = citationsForRule(item.ruleId, sources);
    const clauseVote = toVote("clause", item.clauseVote, panel.clause);
    const devilVote = toVote("devil", item.devilVote, panel.devil);

    let decision = baseDecision(item);
    let decisionReason = defaultDecisionReason(item, decision);

    if (decision === "adopt" && (!clauseVote || !devilVote)) {
      decision = "hold";
      decisionReason = "adopt 需要两张票都成功产出；本项至少一张验证器票缺失，挂起";
    }
    if (decision === "adopt" && sourceCitations.length === 0) {
      decision = "downgrade";
      decisionReason = "无条文锚：合同锚存在，但无法指回规范条文，adopt 降级为待人工确认";
      sourceDowngrades.push(item.findingId);
    }
    if (decision === "adopt" && sourceCitations.every((c) => c.tier === "industry")) {
      decision = "downgrade";
      decisionReason = "只有行业惯例依据，不能 adopt，降级为待人工确认";
      sourceDowngrades.push(item.findingId);
    }

    const validVotes = [clauseVote, devilVote].filter((v) => v && v.weight > 0).length;
    const reviewErrors = [...item.errors];
    const addDError = (roleLabel: "条款派" | "反方", vote: RawVote | undefined) => {
      if (!vote || vote.grade !== "D") return;
      if (reviewErrors.some((e) => e.includes(`${roleLabel}证据等级 D`))) return;
      reviewErrors.push(
        `${roleLabel}证据等级 D：${vote.evidence ? "引文无法在合同原文中定位" : "没有提供任何证据"}；该票按 0 计`,
      );
    };
    addDError("条款派", item.clauseVote);
    addDError("反方", item.devilVote);
    if (item.hallucinations > 0 && !reviewErrors.some((e) => e.includes("证据等级 D"))) {
      reviewErrors.push(`发现 ${item.hallucinations} 张 D 级证据票，已按 0 权计；结论不能建立在无法定位的证据上`);
    }

    return ReviewFinding.parse({
      id: item.findingId,
      ruleId: item.ruleId,
      title: hit.rule.title,
      claim: item.claim,
      direction: item.direction,
      severity: hit.rule.severity,
      contractAnchor,
      sourceCitations,
      review: {
        clauseVote,
        devilVote,
        score: item.score ?? 0,
        validVotes,
        decision,
        decisionReason,
        hallucinationCount: item.hallucinations,
        errors: reviewErrors,
      },
    });
  });

  const byDecision = (d: string) => items.filter((i) => i.review.decision === d).length;
  const stats = {
    hits: hits.length,
    voted: items.length,
    adopt: byDecision("adopt"),
    downgrade: byDecision("downgrade"),
    drop: byDecision("drop"),
    hold: byDecision("hold"),
    hallucinations: items.reduce((s, i) => s + i.review.hallucinationCount, 0),
    calls: items.length * 2,
    promptTokens: input.promptTokens ?? 0,
  };

  const planId = input.plan?.planId ?? input.planId ?? `PLAN-${runId}`;
  const focus = [...(input.request?.focus ?? DEFAULT_FOCUS)];
  const request = input.request ?? buildReviewRequest({
    parsed,
    contractFile: input.contractFile,
    hits,
    panel,
    sources,
    generatedAt,
    planId,
    requestId: input.plan?.requestId ?? `REQ-${runId}`,
    focus,
  });

  // 计划确认流程会把已确认的计划传进来；CLI/旧路径仍可从同一套确定性函数生成。
  const plan = input.plan ?? buildReviewPlan({
    parsed,
    contractFile: input.contractFile,
    hits,
    panel,
    sources,
    generatedAt,
    planId,
    requestId: request.requestId,
    focus,
    durationSecHint: input.durationSec,
  });
  if (plan.requestId !== request.requestId) {
    throw new Error("计划 requestId 与审查请求不一致");
  }
  if (request.contract.hash !== parsed.contentHash) {
    throw new Error("审查请求的合同 hash 与当前合同不一致");
  }
  if (input.plan && input.plan.planId !== planId) {
    throw new Error("计划 planId 不一致");
  }

  const run = ReviewRun.parse({
    runId,
    planId,
    contractHash: parsed.contentHash,
    status: "succeeded",
    startedAt: generatedAt,
    finishedAt,
    models: {
      planner: "deterministic",
      clause: panel.clause.model,
      devil: panel.devil.model,
      families: {
        planner: "deterministic",
        clause: panel.clause.family,
        devil: panel.devil.family,
      },
    },
    items,
    notes: [
      ...notes.map((h) => ({
        findingId: h.finding.id,
        note: "规则判定为有利（反向条款），不进入投票。偏离示范文本不等于不利。",
      })),
      ...sourceDowngrades.map((findingId) => ({
        findingId,
        note: "无条文锚：合同锚存在，但无法指回规范条文，adopt 已降级为 downgrade。",
      })),
    ],
    stats,
    evidencePackDir: input.evidencePackDir,
  });

  const report = ReviewReport.parse({
    reportId: `RPT-${runId}`,
    runId,
    sku: request.sku,
    title: `建筑合同审查报告 · ${request.contract.file}`,
    generatedAt: finishedAt,
    summary: stats,
    findings: items,
    sourceIndex: sourceIndex(sources.docs),
    evidencePackDir: input.evidencePackDir,
    disclaimer: "本报告为合同文本比对结果，不构成法律意见；downgrade 项需人工复核，adopt 项仍需结合项目事实判断。",
  });

  return { runId, request, plan, run, report, sourceDowngrades };
}
