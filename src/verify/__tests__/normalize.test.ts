import { describe, expect, it } from "vitest";
import { claimNumbersAppearIn, cnToNumber, extractNumbers, normalizeForMatch } from "../normalize";

describe("归一化 ① 空白与全半角", () => {
  it("全角数字与空格差异被抹平", () => {
    expect(normalizeForMatch("２８ 天")).toBe("28天");
    expect(normalizeForMatch("28　天")).toBe("28天");
  });

  it("中文标点被移除", () => {
    expect(normalizeForMatch("承包人，应当在……期限内。")).toBe("承包人应当在期限内");
  });

  it("Markdown 强调标记不参与比对", () => {
    expect(normalizeForMatch("**发包人应当支付**")).toBe(normalizeForMatch("发包人应当支付"));
  });
});

describe("归一化 ② 行尾连字符", () => {
  it("PDF 软换行连字符被合并", () => {
    expect(normalizeForMatch("工程-\n变更")).toBe("工程变更");
    expect(normalizeForMatch("工程‐\n变更")).toBe("工程变更");
  });
});

describe("归一化 ③ 数值（中文数字 ↔ 阿拉伯数字）", () => {
  it.each([
    ["二十八", 28],
    ["五十六", 56],
    ["十五", 15],
    ["二百", 200],
    ["三千五百", 3500],
    ["一", 1],
  ])("中文数字 %s → %i", (cn, expected) => {
    expect(cnToNumber(cn)).toBe(expected);
  });

  it("百分之三 与 3% 抽取为同一个数值", () => {
    expect(extractNumbers("百分之三")).toContain(3);
    expect(extractNumbers("3%")).toContain(3);
    expect(extractNumbers("百分之三")).toContain(extractNumbers("3%")[0]);
  });

  it("申报的数值出现在条款里（中文写法也算命中）", () => {
    expect(claimNumbersAppearIn("应在 56 日内递交索赔意向", "承包人应在五十六日内递交索赔意向通知书")).toBe(true);
  });

  it("申报的数值不出现在条款里（不能靠别的数字蒙混）", () => {
    expect(claimNumbersAppearIn("应在 56 日内递交索赔意向", "承包人应在二十八日内递交索赔意向通知书")).toBe(false);
  });

  it("claim 没有数字时不触发数值复查", () => {
    expect(claimNumbersAppearIn("应约定默示认可", "双方另行商定")).toBe(true);
  });
});
