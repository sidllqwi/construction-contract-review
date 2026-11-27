import { z } from "zod";
import { normalizeForMatch } from "../verify/normalize";

/**
 * 产品级数据契约（不是模型输出的 schema）。
 * 命名固定：ReviewRequest → ReviewPlan → ReviewRun → ReviewReport。
 * 现有 verify/schema.ts 里的 Finding/Verdict 是“模型输出”层，这里用 ReviewFinding 区分。
 */

const Id = z.string().min(1);
const IsoTime = z.string().min(1);
const Sha256 = z.string().regex(/^[a-f0-9]{64}$/i, "必须是 64 位 sha256");
const Tier = z.enum(["mandatory", "demonstration", "industry"]);
const Grade = z.enum(["A", "C", "D"]);
const Decision = z.enum(["adopt", "downgrade", "drop", "hold"]);
const VoteValue = z.union([z.literal(-1), z.literal(0), z.literal(1)]);

/** 合同锚：quote 必须能按 offset 从整份 raw 切回 */
export const ContractAnchor = z
  .object({
    clauseNo: z.string().min(1),
    page: z.number().int().positive(),
    startOffset: z.number().int().nonnegative(),
    endOffset: z.number().int().nonnegative(),
    quote: z.string().min(1),
  })
  .refine((a) => a.endOffset > a.startOffset, "endOffset 必须大于 startOffset");

export type ContractAnchor = z.infer<typeof ContractAnchor>;

export const SourceArticle = z.object({
  no: z.string().min(1),
  text: z.string().min(1),
  note: z.string().optional(),
});

export const SourceDoc = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    issuer: z.string().min(1),
    docNo: z.string().optional(),
    version: z.string().min(1),
    effectiveFrom: z.string().min(1),
    effectiveTo: z.string().optional(),
    tier: Tier,
    url: z.string().url(),
    snapshotHash: Sha256,
    articles: z.array(SourceArticle).min(1),
  })
  .refine(
    (doc) => !doc.effectiveTo || doc.effectiveTo >= doc.effectiveFrom,
    "effectiveTo 不能早于 effectiveFrom",
  );

export type SourceDoc = z.infer<typeof SourceDoc>;

export const SourceCitation = z.object({
  sourceId: z.string().min(1),
  articleNo: z.string().min(1),
  quote: z.string().min(1),
  url: z.string().url(),
  tier: Tier,
  version: z.string().min(1),
  effectiveFrom: z.string().min(1),
  note: z.string().min(1).optional(),
});

export type SourceCitation = z.infer<typeof SourceCitation>;

export const SpanEvidence = z
  .object({
    kind: z.literal("span"),
    page: z.number().int().positive(),
    startOffset: z.number().int().nonnegative(),
    endOffset: z.number().int().nonnegative(),
    quote: z.string().min(1),
  })
  .refine((e) => e.endOffset > e.startOffset, "span 的 endOffset 必须大于 startOffset");

export const ClauseOnlyEvidence = z.object({
  kind: z.literal("clause_only"),
  clauseNo: z.string().min(1),
});

export const EvidenceRef = z.union([SpanEvidence, ClauseOnlyEvidence]).nullable();

const WeightForGrade: Record<"A" | "C" | "D", number> = { A: 1, C: 0.3, D: 0 };

export const ReviewVote = z
  .object({
    role: z.enum(["clause", "devil"]),
    model: z.string().min(1),
    family: z.string().min(1),
    vote: VoteValue,
    grade: Grade,
    weight: z.number().nonnegative(),
    reason: z.string().min(1),
    evidence: EvidenceRef,
  })
  .refine(
    (v) => Math.abs(v.weight - WeightForGrade[v.grade]) < 1e-9,
    "weight 必须与 grade 对应：A=1 / C=0.3 / D=0",
  );

export type ReviewVote = z.infer<typeof ReviewVote>;

export const ReviewFinding = z
  .object({
    id: z.string().min(1),
    ruleId: z.string().min(1),
    title: z.string().min(1),
    claim: z.string().min(1),
    direction: z.enum(["adverse", "protection"]),
    severity: z.enum(["critical", "major", "minor"]),
    contractAnchor: ContractAnchor,
    sourceCitations: z.array(SourceCitation),
    review: z.object({
      clauseVote: ReviewVote.nullable(),
      devilVote: ReviewVote.nullable(),
      score: z.number(),
      validVotes: z.number().int().nonnegative(),
      decision: Decision,
      decisionReason: z.string().min(1).optional(),
      hallucinationCount: z.number().int().nonnegative(),
      errors: z.array(z.string()).default([]),
    }),
  })
  .superRefine((finding, ctx) => {
    if (finding.review.decision !== "adopt") return;
    if (!finding.review.clauseVote || !finding.review.devilVote) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "adopt 必须两张票都成功产出",
      });
    }
    if (finding.sourceCitations.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "adopt 必须至少有 1 条 SourceCitation（合同锚 + 条文锚）",
      });
      return;
    }
    if (finding.sourceCitations.every((c) => c.tier === "industry")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "只有行业惯例依据时不能 adopt，最多 downgrade",
      });
    }
  });

export type ReviewFinding = z.infer<typeof ReviewFinding>;

export const ReviewRequest = z
  .object({
    requestId: Id,
    contract: z.object({
      file: z.string().min(1),
      hash: Sha256,
      pages: z.number().int().positive(),
      clauses: z.number().int().positive(),
    }),
    sku: z.enum(["risk_list", "revision_advice"]),
    stance: z.literal("contractor"), // v0.1 只开放承包人；owner/neutral 不开放
    sourceMode: z.enum(["builtin", "selected"]),
    sourceIds: z.array(z.string().min(1)),
    strictness: z.enum(["mandatory", "with_demonstration", "all"]),
    focus: z.array(
      z.enum(["payment", "settlement", "schedule", "change", "claim", "warranty", "jurisdiction", "risk"]),
    ),
    brief: z.string().max(500),
    outputFormat: z.literal("html_json"),
    createdAt: IsoTime,
  })
  .superRefine((req, ctx) => {
    if (req.sourceMode === "selected" && req.sourceIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "sourceMode=selected 时 sourceIds 不能为空",
      });
    }
  });

export type ReviewRequest = z.infer<typeof ReviewRequest>;

export const ReviewPlan = z.object({
  planId: Id,
  requestId: Id,
  rulePacks: z
    .array(
      z.object({
        id: z.string().min(1),
        rules: z.array(z.string().min(1)),
        reason: z.string().min(1),
      }),
    )
    .min(1),
  sources: z.array(
    z.object({
      sourceId: z.string().min(1),
      articles: z.array(z.string().min(1)),
    }),
  ),
  exclusions: z.array(z.string()),
  modelRoles: z.object({
    planner: z.string().min(1),
    clause: z.string().min(1),
    devil: z.string().min(1),
  }),
  estimated: z.object({
    calls: z.number().int().nonnegative(),
    promptTokens: z.number().int().nonnegative(),
    durationSec: z.number().int().nonnegative(),
  }),
  requiresConfirmation: z.literal(true),
  createdBy: z.enum(["planner-model", "deterministic"]),
  createdAt: IsoTime,
});

export type ReviewPlan = z.infer<typeof ReviewPlan>;

export const RunStats = z.object({
  hits: z.number().int().nonnegative(),
  voted: z.number().int().nonnegative(),
  adopt: z.number().int().nonnegative(),
  downgrade: z.number().int().nonnegative(),
  drop: z.number().int().nonnegative(),
  hold: z.number().int().nonnegative(),
  hallucinations: z.number().int().nonnegative(),
  calls: z.number().int().nonnegative(),
  promptTokens: z.number().int().nonnegative(),
});

export type RunStats = z.infer<typeof RunStats>;

export const ReviewRun = z.object({
  runId: Id,
  planId: Id,
  contractHash: Sha256,
  status: z.enum(["running", "succeeded", "failed", "cancelled"]),
  startedAt: IsoTime,
  finishedAt: IsoTime.optional(),
  models: z.object({
    planner: z.string().min(1),
    clause: z.string().min(1),
    devil: z.string().min(1),
    families: z.record(z.string()),
  }),
  items: z.array(ReviewFinding),
  notes: z.array(z.object({ findingId: z.string().min(1), note: z.string().min(1) })),
  stats: RunStats,
  evidencePackDir: z.string().min(1),
});

export type ReviewRun = z.infer<typeof ReviewRun>;

export const ReviewReport = z.object({
  reportId: Id,
  runId: Id,
  sku: z.enum(["risk_list", "revision_advice"]),
  title: z.string().min(1),
  generatedAt: IsoTime,
  summary: RunStats,
  findings: z.array(ReviewFinding),
  sourceIndex: z.array(
    z.object({
      sourceId: z.string().min(1),
      title: z.string().min(1),
      issuer: z.string().min(1),
      version: z.string().min(1),
      effectiveFrom: z.string().min(1),
      url: z.string().url(),
      tier: Tier,
    }),
  ),
  evidencePackDir: z.string().min(1),
  disclaimer: z.string().min(1),
});

export type ReviewReport = z.infer<typeof ReviewReport>;

export const RevisionSuggestion = z
  .object({
    id: Id,
    findingId: Id,
    originalAnchor: ContractAnchor,
    direction: z.array(z.string().min(1)).min(1).max(5),
    proposedText: z.string().optional(),
    sourceCitations: z.array(SourceCitation).min(1),
    sideEffects: z.array(z.string().min(1)),
    requiresHumanReview: z.literal(true),
    model: z.string().min(1),
  })
  .superRefine((s, ctx) => {
    if (s.proposedText && s.proposedText.trim().length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "proposedText 不能是空字符串" });
    }
  });

export type RevisionSuggestion = z.infer<typeof RevisionSuggestion>;

export const EvidencePack = z.object({
  runId: Id,
  finding: ReviewFinding,
  rule: z.object({ id: z.string().min(1), title: z.string().min(1), baselineRef: z.string() }),
  sourceDocs: z.array(SourceDoc),
  prompts: z.object({ clause: z.string().min(1), devil: z.string().min(1) }),
  raw: z.object({ clause: z.string(), devil: z.string() }),
  graded: z.array(
    z.object({
      role: z.enum(["clause", "devil"]),
      grade: Grade,
      weight: z.number().nonnegative(),
      detail: z.string(),
    }),
  ),
  createdAt: IsoTime,
});

export type EvidencePack = z.infer<typeof EvidencePack>;

/** 合同锚必须在 raw 中按 offset 切回（允许归一化匹配） */
export function assertContractAnchor(anchor: ContractAnchor, raw: string): void {
  const parsed = ContractAnchor.parse(anchor);
  const slice = raw.slice(parsed.startOffset, parsed.endOffset);
  if (normalizeForMatch(slice) !== normalizeForMatch(parsed.quote)) {
    throw new Error(
      `合同锚对不上：offset ${parsed.startOffset}-${parsed.endOffset} 切出「${slice}」，引用是「${parsed.quote}」`,
    );
  }
}

/** 条文引用必须在 SourceDoc 的条文原文中逐字命中，且版本/生效日期一致 */
export function assertCitationAgainstSource(citation: SourceCitation, docs: SourceDoc[]): void {
  const parsed = SourceCitation.parse(citation);
  const doc = docs.find((d) => d.id === parsed.sourceId);
  if (!doc) throw new Error(`找不到依据源：${parsed.sourceId}`);
  if (doc.version !== parsed.version) {
    throw new Error(`依据源版本不一致：${parsed.sourceId} 快照 ${doc.version}，引用 ${parsed.version}`);
  }
  if (doc.effectiveFrom !== parsed.effectiveFrom) {
    throw new Error(
      `依据源生效日期不一致：${parsed.sourceId} 快照 ${doc.effectiveFrom}，引用 ${parsed.effectiveFrom}`,
    );
  }
  if (doc.url !== parsed.url) {
    throw new Error(`依据源链接与快照不一致：${parsed.sourceId}`);
  }
  const article = doc.articles.find((a) => a.no === parsed.articleNo);
  if (!article) throw new Error(`依据源 ${parsed.sourceId} 没有条文 ${parsed.articleNo}`);
  if (!normalizeForMatch(article.text).includes(normalizeForMatch(parsed.quote))) {
    throw new Error(
      `条文引用对不上：${parsed.sourceId} 第 ${parsed.articleNo} 条里找不到「${parsed.quote}」`,
    );
  }
}
