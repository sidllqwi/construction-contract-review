import { describe, expect, it } from "vitest";
import { citationsForRule } from "../citations";
import { loadSources } from "../load";

const sources = loadSources();

describe("规则到条文锚", () => {
  it("PAY-03 能指回建质 138 号第七条，且引文逐字命中", () => {
    const citations = citationsForRule("PAY-03", sources);
    expect(citations).toHaveLength(1);
    expect(citations[0]).toMatchObject({
      sourceId: "SRC-MOHURD-2017-138",
      articleNo: "7",
      tier: "mandatory",
    });
    expect(citations[0].quote).toContain("3%");
  });

  it("TIME-02 能指回民法典第五百八十五条", () => {
    expect(citationsForRule("TIME-02", sources)[0]).toMatchObject({
      sourceId: "SRC-CIVIL-CODE-585",
      articleNo: "585",
      tier: "mandatory",
    });
  });

  it("CLM-01 能指回 GF-2017-0201 第 19.1 条", () => {
    expect(citationsForRule("CLM-01", sources)[0]).toMatchObject({
      sourceId: "SRC-GF2017-0201",
      articleNo: "19.1",
      tier: "demonstration",
    });
  });

  it("PRICE-01 能指回 GF-2017-0201 第 11.1 条", () => {
    expect(citationsForRule("PRICE-01", sources)[0]).toMatchObject({
      sourceId: "SRC-GF2017-0201",
      articleNo: "11.1",
      tier: "demonstration",
    });
  });

  it("PAY-01 能同时指回条例第九条和最高法批复第一项", () => {
    const citations = citationsForRule("PAY-01", sources);
    expect(citations).toHaveLength(2);
    expect(citations.map((c) => c.sourceId)).toEqual(
      expect.arrayContaining(["SRC-SME-PAY-2025", "SRC-SPC-2024-11"]),
    );
    expect(citations.every((c) => c.tier === "mandatory")).toBe(true);
  });

  it("QTY-01 能指回 GF-2017-0201 第 1.13 条", () => {
    expect(citationsForRule("QTY-01", sources)[0]).toMatchObject({
      sourceId: "SRC-GF2017-0201",
      articleNo: "1.13",
      tier: "demonstration",
    });
  });

  it("CHG-02 能指回 GF-2017-0201 第 10.4.2 条", () => {
    expect(citationsForRule("CHG-02", sources)[0]).toMatchObject({
      sourceId: "SRC-GF2017-0201",
      articleNo: "10.4.2",
      tier: "demonstration",
    });
  });

  it("MISS-01 能指回 GF-2017-0201 第 15.2 / 15.3.3 条", () => {
    const citations = citationsForRule("MISS-01", sources);
    expect(citations.map((c) => c.articleNo)).toEqual(["15.2", "15.3.3"]);
    expect(citations.every((c) => c.sourceId === "SRC-GF2017-0201")).toBe(true);
  });

  it("RISK-01 能指回 GF-2017-0201 第 17.3 条的分担规则", () => {
    const citations = citationsForRule("RISK-01", sources);
    expect(citations).toHaveLength(2);
    expect(citations.every((c) => c.sourceId === "SRC-GF2017-0201" && c.articleNo === "17.3")).toBe(true);
  });

  it("SETTLE-01 只接司法实践说明，不能当强制依据", () => {
    const citations = citationsForRule("SETTLE-01", sources);
    expect(citations).toHaveLength(1);
    expect(citations[0]).toMatchObject({
      sourceId: "SRC-BJ1ZY-2026-GAOGU",
      articleNo: "2.3",
      tier: "industry",
    });
    expect(citations[0].quote).toContain("请求法院调减违约金");
  });
});
