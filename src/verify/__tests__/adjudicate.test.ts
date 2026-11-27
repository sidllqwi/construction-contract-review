import { describe, expect, it } from "vitest";
import { adjudicate } from "../adjudicate";
import type { GradedVerdict } from "../grade";
import type { Verdict } from "../schema";

const graded = (
  grade: GradedVerdict["grade"],
  vote: number,
  modelFamily: string,
  role: Verdict["role"] = "clause",
): GradedVerdict => {
  const weight = grade === "A" ? 1 : grade === "C" ? 0.3 : 0;
  return {
    verdict: {
      findingId: "F1",
      role,
      modelFamily,
      vote: vote as Verdict["vote"],
      evidence: null,
      reason: "测试用",
    },
    grade,
    weight,
    hallucination: grade === "D",
    detail: "",
  };
};

describe("加权判决", () => {
  it("A+1 / C+1 / D−1 → 得分 1.0，采纳；D 票不进分母，但计入幻觉", () => {
    const result = adjudicate(
      "F1",
      [graded("A", 1, "qwen"), graded("C", 1, "qwen"), graded("D", -1, "claude", "devil")],
    );
    expect(result.score).toBeCloseTo(1, 5);
    expect(result.decision).toBe("adopt");
    expect(result.hallucinationCount).toBe(1);
    expect(result.validVotes).toBe(2);
  });

  it("全部 D 票 → 有效票 0，挂起", () => {
    const result = adjudicate("F1", [graded("D", 1, "qwen"), graded("D", -1, "qwen")]);
    expect(result.validVotes).toBe(0);
    expect(result.decision).toBe("hold");
    expect(result.hallucinationCount).toBe(2);
  });

  it("只有一张有效票 → 挂起，不硬判", () => {
    const result = adjudicate("F1", [graded("A", 1, "qwen"), graded("D", -1, "claude")]);
    expect(result.validVotes).toBe(1);
    expect(result.decision).toBe("hold");
  });

  it("同族不再打折：两票权重原样进入，避免用不存在的提案家族做锚点", () => {
    const result = adjudicate(
      "F1",
      [graded("C", 1, "claude"), graded("C", 1, "qwen")],
    );
    const sameFamily = result.contributions.find((c) => c.modelFamily === "claude")!;
    const other = result.contributions.find((c) => c.modelFamily === "qwen")!;
    expect(sameFamily.effectiveWeight).toBeCloseTo(0.3, 5);
    expect(other.effectiveWeight).toBeCloseTo(0.3, 5);
  });

  it("一正一负、权重相当 → 降级为待人工确认", () => {
    const result = adjudicate(
      "F1",
      [graded("A", 1, "qwen"), graded("C", -1, "deepseek", "devil")],
    );
    // (1.0 - 0.3) / 1.3 ≈ 0.538 → 低于 0.6，落入降级区
    expect(result.score).toBeCloseTo(0.538, 3);
    expect(result.decision).toBe("downgrade");
  });

  it("两张反对票 → 丢弃", () => {
    const result = adjudicate("F1", [graded("A", -1, "qwen"), graded("C", -1, "qwen")]);
    expect(result.decision).toBe("drop");
  });
});
