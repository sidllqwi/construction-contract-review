import { createHash } from "node:crypto";
import { makeTree, type ClauseTree } from "../verify/grade";

export interface PageRange {
  page: number;
  startOffset: number;
  endOffset: number;
}

export interface ParsedContract {
  raw: string;
  tree: ClauseTree;
  pages: PageRange[];
  contentHash: string;
  /** 任意全局偏移落在第几页 */
  pageOf: (offset: number) => number;
}

const PAGE_MARK = /^【第\s*(\d+)\s*页】$/;
const SECTION_HEAD = /^##\s+(\d+)(?:\.\d+)?\.\s*(.*)$/;
const CLAUSE_LINE = /^(\d+(?:\.\d+)+)\s+(.+)$/;

/**
 * 把带页码标记的 Markdown 合同解析成条款树。
 * 关键约束：每个条款的 text 是原文的**精确切片**，startOffset 是它在 raw 中的绝对偏移。
 * 只有这样，"指回原文"才是可验证的，而不是靠重新排版后的字符串碰运气。
 */
export function parseContract(raw: string): ParsedContract {
  const lines = raw.split("\n");
  const lineOffsets: number[] = [];
  let cursor = 0;
  for (const line of lines) {
    lineOffsets.push(cursor);
    cursor += line.length + 1;
  }

  interface Draft {
    no: string;
    section: string;
    sectionTitle: string;
    page: number;
    start: number;
    lastLine: number;
  }

  const drafts: Draft[] = [];
  const pageStart: Array<{ page: number; offset: number }> = [];
  let page = 1;
  let section = "";
  let sectionTitle = "";
  let current: Draft | null = null;

  lines.forEach((line, i) => {
    const pageMatch = line.match(PAGE_MARK);
    if (pageMatch) {
      page = Number(pageMatch[1]);
      pageStart.push({ page, offset: lineOffsets[i] + line.length + 1 });
      current = null;
      return;
    }

    const head = line.match(SECTION_HEAD);
    if (head) {
      section = `第${head[1]}条`;
      sectionTitle = (head[2] ?? "").trim();
      current = null;
      return;
    }

    const clause = line.match(CLAUSE_LINE);
    if (clause) {
      current = { no: clause[1], section, sectionTitle, page, start: lineOffsets[i], lastLine: i };
      drafts.push(current);
      return;
    }

    if (current && line.trim().length > 0) current.lastLine = i;
  });

  const tree = makeTree(
    drafts.map((d) => ({
      no: d.no,
      section: d.section,
      sectionTitle: d.sectionTitle,
      page: d.page,
      startOffset: d.start,
      text: raw.slice(d.start, lineOffsets[d.lastLine] + lines[d.lastLine].length),
    })),
  );

  // 别名：允许用"第 4 条""专用条款第 4.1 条"这类常见指代命中
  for (const node of tree.clauses) {
    tree.byNo.set(node.no.toLowerCase(), node);
    tree.byNo.set(`第${node.no}条`, node);
    tree.byNo.set(`专用条款第${node.no}条`, node);
    const head = node.no.split(".")[0];
    const sectionKey = `第${head}条`;
    if (!tree.byNo.has(sectionKey)) tree.byNo.set(sectionKey, node);
  }

  const pages: PageRange[] = pageStart.map((p, i) => ({
    page: p.page,
    startOffset: p.offset,
    endOffset: i + 1 < pageStart.length ? pageStart[i + 1].offset : raw.length,
  }));

  const pageOf = (offset: number): number => {
    let found = pages[0]?.page ?? 1;
    for (const p of pages) if (offset >= p.startOffset) found = p.page;
    return found;
  };

  return {
    raw,
    tree,
    pages,
    contentHash: createHash("sha256").update(raw, "utf8").digest("hex"),
    pageOf,
  };
}
