import { claimNumbersAppearIn, normalizeForMatch } from "./normalize";
import type { Finding, Verdict } from "./schema";

export interface ClauseNode {
  no: string;
  /** 所属章节，如"第 4 条"；用于按章节聚合扫描 */
  section?: string;
  /** 章节标题，如"变更"；用于按标题定位，兼容不同合同的章节编号 */
  sectionTitle?: string;
  title: string;
  text: string;
  page: number;
  /** 该条款正文在整份文档中的起始偏移 */
  startOffset: number;
}

export interface ClauseTree {
  clauses: ClauseNode[];
  byNo: Map<string, ClauseNode>;
}

const keyOf = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 把条款数组拼成一棵带全局偏移的树；偏移用于 span 定位 */
export function makeTree(
  nodes: Array<{
    no: string;
    section?: string;
    sectionTitle?: string;
    text: string;
    page: number;
    title?: string;
    /** 真实文档中的绝对偏移；不传则按数组顺序累加（单测用） */
    startOffset?: number;
  }>,
): ClauseTree {
  let cursor = 0;
  const clauses: ClauseNode[] = nodes.map((n) => {
    const node: ClauseNode = {
      no: n.no,
      section: n.section,
      sectionTitle: n.sectionTitle,
      title: n.title ?? "",
      text: n.text,
      page: n.page,
      startOffset: n.startOffset ?? cursor,
    };
    cursor = node.startOffset + node.text.length;
    return node;
  });
  const byNo = new Map<string, ClauseNode>();
  for (const c of clauses) byNo.set(keyOf(c.no), c);
  return { clauses, byNo };
}

export function lookupClause(tree: ClauseTree, no: string): ClauseNode | undefined {
  const direct = tree.byNo.get(keyOf(no));
  if (direct) return direct;
  const nums = no.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length === 0) return undefined;
  const last = nums[nums.length - 1];
  return (
    tree.byNo.get(keyOf(`第${last}条`)) ??
    tree.byNo.get(keyOf(last)) ??
    tree.byNo.get(keyOf(`专用条款第${last}条`))
  );
}

export interface SpanRef {
  page: number;
  startOffset: number;
  endOffset: number;
  quote: string;
}

/** 在某个条款里定位一段文字，生成 span；命中失败返回 null */
export function locateSpan(
  tree: ClauseTree,
  clauseNo: string,
  needle: string,
  occurrence = 0,
): SpanRef | null {
  const clause = lookupClause(tree, clauseNo);
  if (!clause) return null;
  let idx = -1;
  let from = 0;
  for (let i = 0; i <= occurrence; i += 1) {
    idx = clause.text.indexOf(needle, from);
    if (idx < 0) return null;
    from = idx + 1;
  }
  return {
    page: clause.page,
    startOffset: clause.startOffset + idx,
    endOffset: clause.startOffset + idx + needle.length,
    quote: needle,
  };
}

export type Grade = "A" | "C" | "D";

const WEIGHTS: Record<Grade, number> = { A: 1, C: 0.3, D: 0 };

export interface GradedVerdict {
  verdict: Verdict;
  grade: Grade;
  weight: number;
  /** 只有 D 级计入幻觉计数 */
  hallucination: boolean;
  detail: string;
}

export interface GradeContext {
  tree: ClauseTree;
  findings: Map<string, Finding>;
}

export function gradeVerdict(verdict: Verdict, ctx: GradeContext): GradedVerdict {
  const make = (grade: Grade, detail: string): GradedVerdict => ({
    verdict,
    grade,
    weight: WEIGHTS[grade],
    hallucination: grade === "D",
    detail,
  });

  const evidence = verdict.evidence;
  if (!evidence) return make("D", "没有提供任何证据");

  if (evidence.kind === "span") {
    const clause = ctx.tree.clauses.find(
      (c) =>
        evidence.startOffset >= c.startOffset &&
        evidence.startOffset < c.startOffset + c.text.length,
    );
    if (!clause) return make("D", "引用位置不在任何条款范围内");
    if (clause.page !== evidence.page) return make("D", "页码与该条款所在页不一致");

    const slice = clause.text.slice(
      evidence.startOffset - clause.startOffset,
      evidence.endOffset - clause.startOffset,
    );
    if (normalizeForMatch(slice) === normalizeForMatch(evidence.quote)) {
      return make("A", `原文 span 精确命中（${clause.no}）`);
    }
    if (normalizeForMatch(clause.text).includes(normalizeForMatch(evidence.quote))) {
      return make("A", `引用落在同一条款内，偏移略有偏差（${clause.no}）`);
    }
    return make("D", "该位置的文字与引用不符");
  }

  // clause_only：只证明条款存在，不证明内容成立
  const clause = lookupClause(ctx.tree, evidence.clauseNo);
  if (!clause) return make("D", `条款号不存在：${evidence.clauseNo}`);

  const finding = ctx.findings.get(verdict.findingId);
  if (finding && !claimNumbersAppearIn(finding.claim, clause.text)) {
    return make("D", "条款号存在，但声称的数值未出现在该条款");
  }
  return make("C", `条款号存在（${clause.no}），但未落到本合同原文`);
}
