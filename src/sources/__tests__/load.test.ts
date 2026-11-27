import { describe, expect, it } from "vitest";
import { assertCitationAgainstSource } from "../../contracts/review";
import { findArticle, loadSources, sourceIndex } from "../load";

const { docs, byId } = loadSources();

describe("规范条文库", () => {
  it("收录 8 部依据源，ID 唯一且 hash 稳定", () => {
    expect(docs).toHaveLength(8);
    expect(byId.size).toBe(8);
    expect(docs.map((d) => d.id)).toEqual([
      "SRC-MOHURD-2017-138",
      "SRC-GF2017-0201",
      "SRC-CIVIL-CODE-585",
      "SRC-BID-REG-58",
      "SRC-SPC-CIVIL-PROC-28",
      "SRC-SME-PAY-2025",
      "SRC-SPC-2024-11",
      "SRC-BJ1ZY-2026-GAOGU",
    ]);
    expect(docs.every((d) => d.snapshotHash.length === 64)).toBe(true);
  });

  it("质保金 3% 能落到两部依据源的原文", () => {
    const mohurd = byId.get("SRC-MOHURD-2017-138")!;
    const gf = byId.get("SRC-GF2017-0201")!;
    expect(findArticle(mohurd, "7")!.text).toContain("不得高于工程价款结算总额的3%");
    expect(findArticle(gf, "15.3.2")!.text).toContain("不得超过工程价款结算总额的3%");

    const citation = {
      sourceId: "SRC-MOHURD-2017-138",
      articleNo: "7",
      quote: "保证金总预留比例不得高于工程价款结算总额的3%",
      url: mohurd.url,
      tier: "mandatory" as const,
      version: mohurd.version,
      effectiveFrom: mohurd.effectiveFrom,
    };
    expect(() => assertCitationAgainstSource(citation, docs)).not.toThrow();
  });

  it("引用条文里不存在的文字会被拒绝", () => {
    const gf = byId.get("SRC-GF2017-0201")!;
    expect(() =>
      assertCitationAgainstSource(
        {
          sourceId: gf.id,
          articleNo: "15.3.2",
          quote: "质量保证金不得超过5%",
          url: gf.url,
          tier: "demonstration",
          version: gf.version,
          effectiveFrom: gf.effectiveFrom,
        },
        docs,
      ),
    ).toThrow(/找不到/);
  });

  it("sourceIndex 只暴露页面需要的元数据", () => {
    const index = sourceIndex(docs);
    expect(index[0]).toEqual({
      sourceId: "SRC-MOHURD-2017-138",
      title: "建设工程质量保证金管理办法",
      issuer: "住房城乡建设部、财政部",
      version: "2017版",
      effectiveFrom: "2017-07-01",
      url: "https://www.gov.cn/gongbao/content/2017/content_5244884.htm",
      tier: "mandatory",
    });
  });
});
