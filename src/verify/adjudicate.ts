import type { Grade, GradedVerdict } from "./grade";

export interface AdjudicationOptions {
  /** 采纳阈值 */
  adoptThreshold?: number;
  /** 降级阈值，低于此值直接丢弃 */
  downgradeThreshold?: number;
  /** 有效票下限（权重 > 0 的票数） */
  minValidVotes?: number;
}

export type Decision = "adopt" | "downgrade" | "drop" | "hold";

export interface Contribution {
  role: string;
  modelFamily: string;
  grade: Grade;
  /** 核验后的原始权重 A=1 / C=0.3 / D=0 */
  weight: number;
  /** 实际权重（保留字段，当前与 weight 相同） */
  effectiveWeight: number;
  vote: number;
}

export interface Adjudication {
  findingId: string;
  /** Σ(w×vote)/Σw，D 票不进分母 */
  score: number;
  decision: Decision;
  validVotes: number;
  hallucinationCount: number;
  reason: string;
  contributions: Contribution[];
}

export function adjudicate(
  findingId: string,
  graded: GradedVerdict[],
  options: AdjudicationOptions = {},
): Adjudication {
  const {
    adoptThreshold = 0.6,
    downgradeThreshold = 0.2,
    minValidVotes = 2,
  } = options;

  const contributions: Contribution[] = graded.map((g) => ({
    role: g.verdict.role,
    modelFamily: g.verdict.modelFamily,
    grade: g.grade,
    weight: g.weight,
    effectiveWeight: g.weight,
    vote: g.verdict.vote,
  }));

  const valid = contributions.filter((c) => c.effectiveWeight > 0);
  const sumW = valid.reduce((s, c) => s + c.effectiveWeight, 0);
  const sumWV = valid.reduce((s, c) => s + c.effectiveWeight * c.vote, 0);
  const score = sumW === 0 ? 0 : sumWV / sumW;
  const hallucinationCount = graded.filter((g) => g.hallucination).length;

  let decision: Decision;
  let reason: string;

  if (valid.length < minValidVotes) {
    decision = "hold";
    reason = `有效票 ${valid.length} 张，不足 ${minValidVotes} 张，证据不足`;
  } else if (score >= adoptThreshold) {
    decision = "adopt";
    reason = `加权得分 ${score.toFixed(3)} ≥ ${adoptThreshold}，采纳`;
  } else if (score >= downgradeThreshold) {
    decision = "downgrade";
    reason = `加权得分 ${score.toFixed(3)} 落在 [${downgradeThreshold}, ${adoptThreshold})，降级为待人工确认`;
  } else {
    decision = "drop";
    reason = `加权得分 ${score.toFixed(3)} < ${downgradeThreshold}，丢弃`;
  }

  return {
    findingId,
    score,
    decision,
    validVotes: valid.length,
    hallucinationCount,
    reason,
    contributions,
  };
}
