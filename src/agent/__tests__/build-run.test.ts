import { describe, expect, it } from "vitest";
import { buildReviewArtifacts, type ItemResult } from "../build-run";
import { parseContract } from "../../parse/contract";
import { loadRules, scanContract } from "../../rules/scan";
import { loadSources } from "../../sources/load";
import { assertContractAnchor } from "../../contracts/review";

const raw = `# 测试合同

【第 1 页】

## 3. 付款

3.1 建设单位未支付的部分，发包人不承担支付义务。

## 4. 质量保证金

4.1 质量保证金按 5% 预留。

## 7. 计量

7.1 工程量偏差在 ±10% 以内执行原综合单价，超出 ±10% 的部分仍执行原综合单价。

## 9. 竣工结算与审计

9.3 经审计核减率超过 5% 的，按核减金额的 20% 支付违约金。`;

const parsed = parseContract(raw);
const hits = scanContract(parsed, loadRules("rules/base.yaml"));
const sources = loadSources();

const panel = {
  clause: { role: "clause", model: "test-model", family: "test", baseUrl: "https://example.com/v1", apiKey: "x" },
  devil: { role: "devil", model: "test-model", family: "test", baseUrl: "https://example.com/v1", apiKey: "x" },
};

function resultFor(hit: (typeof hits)[number]): ItemResult {
  const span = hit.finding.span!;
  const evidence = {
    kind: "span" as const,
    page: span.page,
    startOffset: span.startOffset,
    endOffset: span.endOffset,
    quote: span.quote,
  };
  const vote = {
    vote: 1,
    grade: "A",
    weight: 1,
    evidence,
    reason: `${hit.rule.id} 测试票`,
  };
  return {
    findingId: hit.finding.id,
    ruleId: hit.rule.id,
    claim: hit.finding.claim,
    clauseNo: hit.finding.clauseNo ?? "",
    direction: hit.direction,
    clauseVote: vote,
    devilVote: { ...vote, reason: `${hit.rule.id} 反方测试票` },
    score: 1,
    decision: "adopt",
    hallucinations: 0,
    errors: [],
  };
}

describe("ReviewRun 构建", () => {
  const built = buildReviewArtifacts({
    parsed,
    contractFile: "测试合同.md",
    hits,
    notes: [],
    results: hits.map(resultFor),
    panel,
    sources,
    generatedAt: "2026-01-01T00:00:00.000Z",
    runId: "RUN-TEST",
    evidencePackDir: "out/runs/RUN-TEST/evidence",
  });

  it("有条文锚的 adopt 保留，无条文锚的 adopt 降级", () => {
    const pay03 = built.run.items.find((i) => i.id === "F-PAY-03")!;
    const pay01 = built.run.items.find((i) => i.id === "F-PAY-01")!;
    const qty01 = built.run.items.find((i) => i.id === "F-QTY-01")!;
    const settle01 = built.run.items.find((i) => i.id === "F-SETTLE-01")!;
    expect(pay03.review.decision).toBe("adopt");
    expect(pay03.sourceCitations).toHaveLength(1);
    expect(pay01.review.decision).toBe("adopt");
    expect(pay01.sourceCitations).toHaveLength(2);
    expect(qty01.review.decision).toBe("adopt");
    expect(qty01.sourceCitations).toHaveLength(1);
    expect(settle01.review.decision).toBe("downgrade");
    expect(settle01.sourceCitations).toHaveLength(1);
    expect(settle01.sourceCitations[0].tier).toBe("industry");
    expect(built.sourceDowngrades).toContain("F-SETTLE-01");
  });

  it("每个合同锚都能按 offset 切回原文", () => {
    for (const item of built.run.items) {
      expect(() => assertContractAnchor(item.contractAnchor, parsed.raw)).not.toThrow();
    }
  });

  it("plan 如实标 deterministic，不冒充 planner 模型", () => {
    expect(built.plan.createdBy).toBe("deterministic");
    expect(built.plan.modelRoles.planner).toBe("deterministic");
    expect(built.plan.requiresConfirmation).toBe(true);
  });

  it("run 统计与 report 来源索引自洽", () => {
    expect(built.run.stats).toMatchObject({ adopt: 3, downgrade: 1, drop: 0, hold: 0 });
    expect(built.report.sourceIndex).toHaveLength(8);
    expect(built.report.findings).toHaveLength(4);
  });

  it("D 票必须写进 errors，而不是只留在统计里", () => {
    const pay03 = hits.map(resultFor).find((r) => r.findingId === "F-PAY-03")!;
    const builtWithD = buildReviewArtifacts({
      parsed,
      contractFile: "测试合同.md",
      hits,
      notes: [],
      results: [
        {
          ...pay03,
          devilVote: { vote: 0, grade: "D", weight: 0, evidence: null, reason: "反方没有提供证据" },
          score: 1,
          decision: "hold",
          hallucinations: 1,
          errors: [],
        },
      ],
      panel,
      sources,
      generatedAt: "2026-01-01T00:00:00.000Z",
      runId: "RUN-TEST-D",
      evidencePackDir: "out/runs/RUN-TEST-D/evidence",
    });
    const item = builtWithD.run.items.find((i) => i.id === "F-PAY-03")!;
    expect(item.review.decision).toBe("hold");
    expect(item.review.errors.join(" ")).toContain("反方证据等级 D");
    expect(item.review.errors.join(" ")).toContain("没有提供任何证据");
  });
});
