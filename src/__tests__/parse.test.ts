import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseContract } from "../parse/contract";

const raw = readFileSync("samples/合同-GF2017改编-含埋伏.md", "utf8");
const parsed = parseContract(raw);

describe("合同解析", () => {
  it("12 个章节共解析出 33 个带编号的条款", () => {
    expect(parsed.tree.clauses.length).toBe(33);
    expect(parsed.pages.map((p) => p.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("条款 text 是原文的精确切片", () => {
    for (const node of parsed.tree.clauses) {
      expect(raw.slice(node.startOffset, node.startOffset + node.text.length)).toBe(node.text);
    }
  });

  it("页码跟着条款走", () => {
    const clause = parsed.tree.byNo.get("11.1")!;
    expect(clause.page).toBe(11);
    expect(parsed.pageOf(clause.startOffset)).toBe(11);
  });

  it("支持'第 4 条'这类章节指代", () => {
    const head = parsed.tree.byNo.get("第4条")!;
    expect(head.no).toBe("4.1");
  });

  it("换一个字，内容 hash 改变（缓存全链路失效的前提）", () => {
    const changed = raw.replace("56 日内", "28 日内");
    expect(parseContract(changed).contentHash).not.toBe(parsed.contentHash);
  });
});
