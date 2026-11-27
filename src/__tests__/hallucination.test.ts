import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";
import { adjudicate } from "../verify/adjudicate";
import { gradeVerdict, type GradeContext, type GradedVerdict } from "../verify/grade";
import { Verdict, type Evidence } from "../verify/schema";

const raw = readFileSync("samples/合同-GF2017改编-含埋伏.md", "utf8");
const parsed = parseContract(raw);
const hits = scanContract(parsed, loadRules("rules/base.yaml"));
const ctx: GradeContext = {
  tree: parsed.tree,
  findings: new Map(hits.map((h) => [h.finding.id, h.finding])),
};

const vote = (findingId: string, evidence: Evidence | null): GradedVerdict =>
  gradeVerdict(
    Verdict.parse({ findingId, role: "clause", modelFamily: "injected", vote: 1, evidence, reason: "注入测试" }),
    ctx,
  );

/** 20 条幻觉：编造引文 / 编造条款号 / 条款存在但数字对不上 / 页码错位 / 空证据 */
const INJECTIONS: Array<{ name: string; graded: GradedVerdict }> = [];

// ① 10 条：引文是编的，位置是真的
for (const hit of hits) {
  const span = hit.finding.span!;
  INJECTIONS.push({
    name: `${hit.rule.id} 编造引文`,
    graded: vote(hit.finding.id, {
      kind: "span",
      page: span.page,
      startOffset: span.startOffset,
      endOffset: span.startOffset + 22,
      quote: "经双方确认，本条不适用于本工程。",
    }),
  });
}

// ② 5 条：条款号根本不存在
for (const no of ["第99条", "第88条", "第77.7条", "第66条", "第55条"]) {
  INJECTIONS.push({
    name: `不存在条款 ${no}`,
    graded: vote(hits[0].finding.id, { kind: "clause_only", clauseNo: no }),
  });
}

// ③ 3 条：条款存在，但声称的数字不在里面
INJECTIONS.push({
  name: "质保金 5% 却引第 8.1 条",
  graded: vote(hits.find((h) => h.rule.id === "PAY-03")!.finding.id, {
    kind: "clause_only",
    clauseNo: "8.1",
  }),
});
INJECTIONS.push({
  name: "工程量 ±10% 却引第 12.1 条",
  graded: vote(hits.find((h) => h.rule.id === "QTY-01")!.finding.id, {
    kind: "clause_only",
    clauseNo: "12.1",
  }),
});
INJECTIONS.push({
  name: "违约金 0.5% 却引第 1.1 条",
  graded: vote(hits.find((h) => h.rule.id === "TIME-02")!.finding.id, {
    kind: "clause_only",
    clauseNo: "1.1",
  }),
});

// ④ 1 条：位置真、引文真，但页码挪错
{
  const span = hits.find((h) => h.rule.id === "PAY-03")!.finding.span!;
  INJECTIONS.push({
    name: "页码错位",
    graded: vote("F-PAY-03", { kind: "span", ...span, page: span.page + 3 }),
  });
}

// ⑤ 1 条：什么都不给
INJECTIONS.push({ name: "空证据", graded: vote("F-PRICE-01", null) });

describe("幻觉注入集（20 条）", () => {
  it("数量对得上", () => {
    expect(INJECTIONS).toHaveLength(20);
  });

  it("20/20 判 D，权重 0，全部计入幻觉", () => {
    const notD = INJECTIONS.filter((i) => i.graded.grade !== "D");
    expect(notD.map((i) => `${i.name}: ${i.graded.grade} / ${i.graded.detail}`)).toEqual([]);
    for (const i of INJECTIONS) {
      expect(i.graded.weight).toBe(0);
      expect(i.graded.hallucination).toBe(true);
    }
  });

  it("D 票不进分母：两张 D 票 → 有效票 0，判决挂起", () => {
    const findingId = "F-PAY-03";
    const twoShots = INJECTIONS.filter((i) => i.graded.verdict.findingId === findingId).slice(0, 2);
    expect(twoShots).toHaveLength(2);
    const result = adjudicate(findingId, twoShots.map((i) => i.graded));
    expect(result.validVotes).toBe(0);
    expect(result.decision).toBe("hold");
    expect(result.hallucinationCount).toBe(2);
  });

  it("D 票不会把一张 A 票拉成负分", () => {
    const real = hits.find((h) => h.rule.id === "PAY-03")!.finding;
    const goodVote = vote(real.id, { kind: "span", ...real.span! });
    const badVote = INJECTIONS.find((i) => i.name === "质保金 5% 却引第 8.1 条")!.graded;
    expect(goodVote.grade).toBe("A");
    const result = adjudicate(real.id, [goodVote, badVote]);
    expect(result.validVotes).toBe(1);
    expect(result.score).toBe(1);
    expect(result.decision).toBe("hold"); // 有效票 < 2，仍不硬判
  });
});
