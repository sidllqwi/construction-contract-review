import { describe, expect, it } from "vitest";
import type { ReviewFinding, SourceCitation } from "../../contracts/review";
import { buildRevisionSuggestions, REVISION_MODEL } from "../revisions";

const citation: SourceCitation = {
  sourceId: "SRC-MOHURD-2017-138",
  articleNo: "7",
  quote: "保证金总预留比例不得高于工程价款结算总额的3%",
  url: "https://www.gov.cn/gongbao/content/2017/content_5244884.htm",
  tier: "mandatory",
  version: "建质〔2017〕138号",
  effectiveFrom: "2017-06-20",
};

function finding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    id: "F-PAY-03",
    ruleId: "PAY-03",
    title: "质量保证金比例超限",
    claim: "质保金 5% 超过 3% 上限",
    direction: "adverse",
    severity: "critical",
    contractAnchor: {
      clauseNo: "4.1",
      page: 4,
      startOffset: 1,
      endOffset: 5,
      quote: "5%",
    },
    sourceCitations: [citation],
    review: {
      clauseVote: null,
      devilVote: null,
      score: 0.8,
      validVotes: 2,
      decision: "adopt",
      hallucinationCount: 0,
      errors: [],
    },
    ...overrides,
  } as ReviewFinding;
}

describe("SKU-R2 方向级修改建议", () => {
  it("只给 adopt 且有条文锚的 finding 生成 3 条方向", () => {
    const result = buildRevisionSuggestions([finding()]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("REV-F-PAY-03");
    expect(result[0].findingId).toBe("F-PAY-03");
    expect(result[0].direction).toHaveLength(3);
    expect(result[0].proposedText).toBeUndefined();
    expect(result[0].sourceCitations).toHaveLength(1);
    expect(result[0].requiresHumanReview).toBe(true);
    expect(result[0].model).toBe(REVISION_MODEL);
  });

  it("downgrade 和无条文锚被跳过；未知规则走保守兜底", () => {
    const downgrade = finding({
      id: "F-MISS-01",
      ruleId: "MISS-01",
      review: { ...finding().review, decision: "downgrade" },
    });
    const noSource = finding({
      id: "F-NO-SOURCE",
      ruleId: "RISK-01",
      sourceCitations: [],
    });
    const unknown = finding({ id: "F-UNKNOWN", ruleId: "UNKNOWN" });
    const result = buildRevisionSuggestions([downgrade, noSource, unknown]);
    expect(result).toHaveLength(1);
    expect(result[0].findingId).toBe("F-UNKNOWN");
    expect(result[0].direction).toHaveLength(3);
    expect(result[0].direction[2]).toContain("配套条款");
  });
});
