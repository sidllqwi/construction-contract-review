import { describe, expect, it } from "vitest";
import {
  assertCitationAgainstSource,
  assertContractAnchor,
  ReviewFinding,
  ReviewRequest,
  ReviewRun,
  SourceDoc,
} from "../review";

const raw = "质量保证金按 5% 预留。";
const start = raw.indexOf("5%");
const end = start + 2;

const anchor = {
  clauseNo: "4.1",
  page: 1,
  startOffset: start,
  endOffset: end,
  quote: "5%",
};

const sourceDoc = SourceDoc.parse({
  id: "SRC-TEST",
  title: "测试依据",
  issuer: "测试机关",
  version: "2026版",
  effectiveFrom: "2026-01-01",
  tier: "demonstration",
  url: "https://example.com/source",
  snapshotHash: "a".repeat(64),
  articles: [
    { no: "15.3", text: "质量保证金总预留比例不得高于工程价款结算总额的3%。" },
  ],
});

const citation = {
  sourceId: "SRC-TEST",
  articleNo: "15.3",
  quote: "不得高于工程价款结算总额的3%",
  url: "https://example.com/source",
  tier: "demonstration" as const,
  version: "2026版",
  effectiveFrom: "2026-01-01",
};

const vote = (role: "clause" | "devil") => ({
  role,
  model: "test-model",
  family: "test",
  vote: 1 as const,
  grade: "A" as const,
  weight: 1,
  reason: "测试",
  evidence: {
    kind: "span" as const,
    page: 1,
    startOffset: start,
    endOffset: end,
    quote: "5%",
  },
});

const finding = (overrides: Record<string, unknown> = {}) => ({
  id: "F-TEST",
  ruleId: "TEST-01",
  title: "测试发现",
  claim: "质量保证金 5%",
  direction: "adverse" as const,
  severity: "major" as const,
  contractAnchor: anchor,
  sourceCitations: [citation],
  review: {
    clauseVote: vote("clause"),
    devilVote: vote("devil"),
    score: 1,
    validVotes: 2,
    decision: "adopt" as const,
    hallucinationCount: 0,
  },
  ...overrides,
});

describe("产品数据契约", () => {
  it("合同锚能按 offset 切回原文", () => {
    expect(() => assertContractAnchor(anchor, raw)).not.toThrow();
    expect(() => assertContractAnchor({ ...anchor, quote: "3%" }, raw)).toThrow(/对不上/);
  });

  it("条文引用必须在 SourceDoc 原文中命中", () => {
    expect(() => assertCitationAgainstSource(citation, [sourceDoc])).not.toThrow();
    expect(() =>
      assertCitationAgainstSource({ ...citation, quote: "不得高于5%" }, [sourceDoc]),
    ).toThrow(/找不到/);
    expect(() =>
      assertCitationAgainstSource({ ...citation, articleNo: "99" }, [sourceDoc]),
    ).toThrow(/没有条文/);
  });

  it("adopt 必须有条文锚，且不能只靠行业惯例", () => {
    const parsed = ReviewFinding.safeParse(finding());
    expect(parsed.success).toBe(true);

    expect(ReviewFinding.safeParse(finding({ sourceCitations: [] })).success).toBe(false);
    expect(
      ReviewFinding.safeParse(
        finding({ sourceCitations: [{ ...citation, tier: "industry" as const }] }),
      ).success,
    ).toBe(false);
  });

  it("ReviewRequest v0.1 不接受 owner / neutral 立场", () => {
    const base = {
      requestId: "RR-1",
      contract: { file: "a.md", hash: "a".repeat(64), pages: 1, clauses: 1 },
      sku: "risk_list" as const,
      sourceMode: "builtin" as const,
      sourceIds: [],
      strictness: "mandatory" as const,
      focus: ["payment" as const],
      brief: "",
      outputFormat: "html_json" as const,
      createdAt: "2026-01-01T00:00:00Z",
    };
    expect(ReviewRequest.safeParse({ ...base, stance: "contractor" }).success).toBe(true);
    expect(ReviewRequest.safeParse({ ...base, stance: "owner" }).success).toBe(false);
    expect(ReviewRequest.safeParse({ ...base, stance: "neutral" }).success).toBe(false);
  });

  it("selected 模式必须给 sourceIds", () => {
    const req = {
      requestId: "RR-1",
      contract: { file: "a.md", hash: "a".repeat(64), pages: 1, clauses: 1 },
      sku: "risk_list" as const,
      stance: "contractor" as const,
      sourceMode: "selected" as const,
      sourceIds: [],
      strictness: "mandatory" as const,
      focus: [],
      brief: "",
      outputFormat: "html_json" as const,
      createdAt: "2026-01-01T00:00:00Z",
    };
    expect(ReviewRequest.safeParse(req).success).toBe(false);
    expect(ReviewRequest.safeParse({ ...req, sourceIds: ["SRC-TEST"] }).success).toBe(true);
  });

  it("ReviewRun 能装下完整 run 元数据", () => {
    const run = {
      runId: "RUN-1",
      planId: "PLAN-1",
      contractHash: "a".repeat(64),
      status: "succeeded" as const,
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: "2026-01-01T00:01:00Z",
      models: { planner: "main", clause: "sub", devil: "sub", families: { main: "gpt", sub: "gpt" } },
      items: [ReviewFinding.parse(finding())],
      notes: [],
      stats: {
        hits: 1,
        voted: 1,
        adopt: 1,
        downgrade: 0,
        drop: 0,
        hold: 0,
        hallucinations: 0,
        calls: 2,
        promptTokens: 8000,
      },
      evidencePackDir: "out/evidence/RUN-1/",
    };
    expect(ReviewRun.safeParse(run).success).toBe(true);
  });
});
