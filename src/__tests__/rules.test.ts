import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";

const raw = readFileSync("samples/合同-GF2017改编-含埋伏.md", "utf8");
const parsed = parseContract(raw);
const rules = loadRules("rules/base.yaml");
const hits = scanContract(parsed, rules);

const EXPECTED = [
  "PRICE-01",
  "PAY-01",
  "PAY-03",
  "TIME-02",
  "CHG-02",
  "QTY-01",
  "RISK-01",
  "SETTLE-01",
  "MISS-01",
  "CLM-01",
];

describe("规则库命中自造合同的 10 个埋伏点", () => {
  it("10 条规则全部命中，且不多不少", () => {
    expect(hits.map((h) => h.rule.id).sort()).toEqual(EXPECTED.sort());
  });

  it("条款号与埋伏点清单一致", () => {
    const byId = new Map(hits.map((h) => [h.rule.id, h.finding.clauseNo]));
    expect(byId.get("PRICE-01")).toBe("2.2");
    expect(byId.get("PAY-01")).toBe("3.3");
    expect(byId.get("PAY-03")).toBe("4.1");
    expect(byId.get("TIME-02")).toBe("5.2");
    expect(byId.get("RISK-01")).toBe("8.1");
    expect(byId.get("SETTLE-01")).toBe("9.3");
    expect(byId.get("CLM-01")).toBe("11.1");
  });

  it("T10 索赔 56 日被判为有利，不是风险", () => {
    const t10 = hits.find((h) => h.rule.id === "CLM-01")!;
    expect(t10.direction).toBe("protection");
    expect(t10.finding.claim).toContain("56");
  });

  it("把 56 改成 20，同一个规则翻成不利（改一个字翻转判决的起点）", () => {
    const mutated = parseContract(raw.replace("56 日内", "20 日内"));
    const flipped = scanContract(mutated, rules).find((h) => h.rule.id === "CLM-01")!;
    expect(flipped.direction).toBe("adverse");
    expect(flipped.finding.claim).toContain("缩短");
  });

  it("其余 9 条都是不利方向", () => {
    const adverse = hits.filter((h) => h.direction === "adverse").map((h) => h.rule.id).sort();
    expect(adverse).toEqual(EXPECTED.filter((id) => id !== "CLM-01").sort());
  });

  it("每条发现的证据切片都等于原文", () => {
    for (const hit of hits) {
      const span = hit.finding.span!;
      expect(raw.slice(span.startOffset, span.endOffset)).toBe(span.quote);
      expect(span.page).toBe(parsed.tree.byNo.get(hit.finding.clauseNo!)!.page);
    }
  });

  it("缺什么也能指到原文（缺陷责任期落 10.2）", () => {
    const miss = hits.find((h) => h.rule.id === "MISS-01")!;
    expect(miss.finding.clauseNo).toBe("10.2");
    expect(miss.finding.span!.quote).toBe("未作约定");
  });
});
