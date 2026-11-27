import { z } from "zod";

/**
 * 证据的两种合法形态。没有第三种：
 * span —— 指向原文某一段，可被核验器精确比对
 * clause_only —— 只给条款号，能证明"条款存在"，但证明不了"内容成立"
 */
export const Evidence = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("span"),
    page: z.number().int().positive(),
    startOffset: z.number().int().nonnegative(),
    endOffset: z.number().int().nonnegative(),
    quote: z.string().min(1),
  }),
  z.object({
    kind: z.literal("clause_only"),
    clauseNo: z.string().min(1),
  }),
]);

/** 提案 agent 的输出：一条风险初稿 */
export const Finding = z.object({
  id: z.string().min(1),
  ruleId: z.string().min(1),
  clauseNo: z.string().nullable(),
  claim: z.string().min(1),
  span: z
    .object({
      page: z.number().int().positive(),
      startOffset: z.number().int().nonnegative(),
      endOffset: z.number().int().nonnegative(),
      quote: z.string().min(1),
    })
    .refine((s) => s.endOffset > s.startOffset, { message: "endOffset 必须大于 startOffset" })
    .nullable(),
  strength: z.enum(["high", "medium", "low"]),
});

/** 验证 agent 的输出：一张票 */
export const Verdict = z.object({
  findingId: z.string().min(1),
  role: z.enum(["clause", "devil"]),
  modelFamily: z.string().min(1),
  vote: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
  evidence: Evidence.nullable(),
  reason: z.string().min(1),
});

export type Evidence = z.infer<typeof Evidence>;
export type Finding = z.infer<typeof Finding>;
export type Verdict = z.infer<typeof Verdict>;
