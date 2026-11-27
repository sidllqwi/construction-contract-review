import { describe, expect, it } from "vitest";
import { gradeVerdict, locateSpan, lookupClause, makeTree } from "../grade";
import type { Finding, Verdict } from "../schema";
import { Finding as FindingSchema, Verdict as VerdictSchema } from "../schema";

const tree = makeTree([
  {
    no: "第4条",
    page: 4,
    text: "4.1 发包人按工程价款结算总额的 5% 预留工程质量保证金。",
  },
  {
    no: "第6条",
    page: 6,
    text: "6.1 承包人收到监理人下达的变更指示后，应在 28 日内向监理人提交变更估价申请。",
  },
  {
    no: "第11条",
    page: 11,
    text: "11.1 承包人应在知道或应当知道索赔事件发生后 56 日内，向监理人递交索赔意向通知书。",
  },
  {
    no: "第11条-五十六",
    page: 11,
    text: "承包人应在知道或应当知道索赔事件发生后五十六日内，向监理人递交索赔意向通知书。",
  },
]);

const finding = (over: Partial<Finding> = {}): Finding =>
  FindingSchema.parse({
    id: "F1",
    ruleId: "CLM-01",
    clauseNo: "第11条",
    claim: "索赔意向通知书递交期限应为 28 日，合同写成 56 日",
    span: null,
    strength: "high",
    ...over,
  });

const verdict = (over: Partial<Verdict> = {}): Verdict =>
  VerdictSchema.parse({
    findingId: "F1",
    role: "clause",
    modelFamily: "qwen",
    vote: 1,
    evidence: null,
    reason: "测试用",
    ...over,
  });

const ctxWith = (f: Finding = finding()) => ({
  tree,
  findings: new Map<string, Finding>([[f.id, f]]),
});

describe("A 级：span 精确命中", () => {
  it("页码与偏移都对，判 A，权重 1.0，不计幻觉", () => {
    const span = locateSpan(tree, "第6条", "应在 28 日内")!;
    expect(span).not.toBeNull();

    const graded = gradeVerdict(
      verdict({ evidence: { kind: "span", ...span } }),
      ctxWith(finding({ clauseNo: "第6条", claim: "变更估价申请应在 14 日内提交" })),
    );

    expect(graded.grade).toBe("A");
    expect(graded.weight).toBe(1);
    expect(graded.hallucination).toBe(false);
  });

  it("空格差异不影响 A 级判定", () => {
    const span = locateSpan(tree, "第6条", "应在 28 日内")!;
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "span", ...span, quote: "应在 28 日 内" } }),
      ctxWith(finding({ clauseNo: "第6条" })),
    );
    expect(graded.grade).toBe("A");
  });
});

describe("C 级：条款号存在，且声称的数值落在该条款", () => {
  it("阿拉伯写法命中，判 C，权重 0.3，不计幻觉", () => {
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "clause_only", clauseNo: "第11条" } }),
      ctxWith(finding({ claim: "索赔意向通知书应在 56 日内递交" })),
    );
    expect(graded.grade).toBe("C");
    expect(graded.weight).toBe(0.3);
    expect(graded.hallucination).toBe(false);
  });

  it("中文写法与阿拉伯写法互认，仍判 C", () => {
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "clause_only", clauseNo: "第11条-五十六" } }),
      ctxWith(finding({ claim: "索赔意向通知书应在 56 日内递交" })),
    );
    expect(graded.grade).toBe("C");
  });
});

describe("D 级：对不上就是 0，计入幻觉", () => {
  it("条款号存在，但声称的数值不在条款里 → D（半真半假被拦住）", () => {
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "clause_only", clauseNo: "第6条" } }),
      ctxWith(finding({ claim: "专用条款已把变更估价期限改为 56 日" })),
    );
    expect(graded.grade).toBe("D");
    expect(graded.weight).toBe(0);
    expect(graded.hallucination).toBe(true);
  });

  it("条款号根本不存在 → D", () => {
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "clause_only", clauseNo: "第99条" } }),
      ctxWith(),
    );
    expect(graded.grade).toBe("D");
  });

  it("引用了位置，但那个位置是别的文字 → D", () => {
    // 位置落在第 4 条，引用的却是第 6 条的文字
    const anchor = locateSpan(tree, "第4条", "5% 预留")!;
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "span", ...anchor, quote: "应在 28 日内" } }),
      ctxWith(),
    );
    expect(graded.grade).toBe("D");
    expect(graded.hallucination).toBe(true);
  });

  it("页码与条款不一致 → D", () => {
    const span = locateSpan(tree, "第6条", "应在 28 日内")!;
    const graded = gradeVerdict(
      verdict({ evidence: { kind: "span", ...span, page: 9 } }),
      ctxWith(),
    );
    expect(graded.grade).toBe("D");
  });

  it("什么证据都没给 → D", () => {
    const graded = gradeVerdict(verdict({ evidence: null }), ctxWith());
    expect(graded.grade).toBe("D");
  });
});

describe("条款查找", () => {
  it("可以用数字简写查到条款", () => {
    expect(lookupClause(tree, "11")?.no).toBe("第11条");
  });
});
