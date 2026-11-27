import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";

const rules = loadRules("rules/base.yaml");

function scan(path: string) {
  const raw = readFileSync(path, "utf8");
  const parsed = parseContract(raw);
  return { raw, parsed, hits: scanContract(parsed, rules) };
}

const beijing = scan("samples/public/北京-东城合同-DC02-2025.md");
const luan = scan("samples/public/六安-建设工程施工合同-GF2017.md");

describe("公开真实合同的规则定位", () => {
  it("北京合同：变更规则不再落到第 6.1 条，而是回到第 10.4 节", () => {
    const chg = beijing.hits.find((h) => h.rule.id === "CHG-02");
    expect(chg).toBeDefined();
    expect(chg!.finding.clauseNo).toBe("10.4.1");
    expect(chg!.finding.clauseNo).not.toBe("6.1");
  });

  it("六安合同：变更规则落到第 10.4.2 条，缺陷责任期不再误报", () => {
    const chg = luan.hits.find((h) => h.rule.id === "CHG-02");
    expect(chg).toBeDefined();
    expect(chg!.finding.clauseNo).toBe("10.4.2");
    expect(luan.hits.some((h) => h.rule.id === "MISS-01")).toBe(false);
  });

  it("真实合同命中的证据切片仍能逐字回到原文", () => {
    for (const contract of [beijing, luan]) {
      for (const hit of contract.hits) {
        const span = hit.finding.span!;
        expect(contract.raw.slice(span.startOffset, span.endOffset)).toBe(span.quote);
      }
    }
  });
});
