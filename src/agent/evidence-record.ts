import type { GradedVerdict } from "../verify/grade";

/** 一个角色实际发出去的提示词和模型原始输出；失败时 raw 允许为空。 */
export interface EvidenceVerifierSnapshot {
  prompt: string;
  raw: string;
  attempts: number;
  error?: string;
}

export interface EvidenceRecordInput {
  /** 合同、规则、条款组等可追溯底稿 */
  base: Record<string, unknown>;
  clause: EvidenceVerifierSnapshot;
  devil: EvidenceVerifierSnapshot;
  graded: GradedVerdict[];
}

/**
 * 证据文件最终形态：结构底稿 + prompts/raw/graded。只做确定性聚合，不调用模型。
 * 旧 run 没有原始输出，不能回填成“真 raw”；调用方必须保留这个边界。
 */
export function buildEvidenceRecord(input: EvidenceRecordInput): Record<string, unknown> {
  const { base, clause, devil, graded } = input;
  return {
    ...base,
    prompts: { clause: clause.prompt, devil: devil.prompt },
    raw: { clause: clause.raw, devil: devil.raw },
    graded: graded.map((g) => ({
      role: g.verdict.role,
      vote: g.verdict.vote,
      grade: g.grade,
      weight: g.weight,
      detail: g.detail,
      hallucination: g.hallucination,
    })),
    attempts: { clause: clause.attempts, devil: devil.attempts },
    errors: [
      ...(clause.error ? [`clause: ${clause.error}`] : []),
      ...(devil.error ? [`devil: ${devil.error}`] : []),
    ],
    createdAt: new Date().toISOString(),
  };
}
