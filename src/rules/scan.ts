import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { z } from "zod";
import type { ParsedContract } from "../parse/contract";
import { Finding } from "../verify/schema";

/**
 * 规则是数据，不是代码。
 * kind 只有三种：presence（写了不该写的）/ absent（该写的没写）/ numeric（数字偏离基准）
 * direction 由 deviation 和实测值算出来，不由 LLM 说了算——这样 T10 的"反向"不会被误报成风险。
 */
export const Rule = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    /** 旧编号；真实合同章节号不同，仅作为 title 匹配失败时的兜底 */
    clause: z.string().min(1),
    /** 章节标题关键字，按优先级尝试；如 ["变更"] / ["缺陷责任"] */
    sectionTitles: z.array(z.string().min(1)).optional(),
    /** 精确条款号优先，如 ["10.4.2", "10.4.1"]；用于 absent 规则别扫整章 */
    targetClauses: z.array(z.string().min(1)).optional(),
    kind: z.enum(["presence", "absent", "numeric"]),
    severity: z.enum(["critical", "major", "minor"]),
    claim: z.string().min(1),
    /** 偏离落在"不利"那一侧时的说法；不给则复用 claim */
    claimWhenAdverse: z.string().optional(),
    baselineRef: z.string().min(1),
    patterns: z.array(z.string()).optional(),
    require: z.array(z.string()).optional(),
    unit: z.enum(["percent", "days"]).optional(),
    baseline: z.number().optional(),
    deviation: z.enum(["higher_is_risk", "higher_is_better", "lower_is_risk"]).optional(),
    fallbackQuote: z.string().optional(),
  })
  .superRefine((rule, ctx) => {
    const need = (cond: boolean, message: string) => {
      if (!cond) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${rule.id}: ${message}` });
    };
    if (rule.kind === "presence") need(!!rule.patterns?.length, "presence 规则必须给 patterns");
    if (rule.kind === "absent") need(!!rule.require?.length, "absent 规则必须给 require");
    if (rule.kind === "numeric") {
      need(rule.unit !== undefined, "numeric 规则必须给 unit");
      need(rule.baseline !== undefined, "numeric 规则必须给 baseline");
      need(rule.deviation !== undefined, "numeric 规则必须给 deviation");
    }
  });

export type Rule = z.infer<typeof Rule>;

export function loadRules(path: string): Rule[] {
  const doc = load(readFileSync(path, "utf8")) as { rules?: unknown } | null;
  return z.array(Rule).parse(doc?.rules ?? []);
}

export type Direction = "adverse" | "protection";

export interface RuleHit {
  rule: Rule;
  direction: Direction;
  finding: Finding;
}

const STRENGTH: Record<Rule["severity"], Finding["strength"]> = {
  critical: "high",
  major: "medium",
  minor: "low",
};

const NUMBER_PATTERN: Record<"percent" | "days", RegExp> = {
  percent: /(\d+(?:\.\d+)?)\s*%/,
  days: /(\d+(?:\.\d+)?)\s*(?:日|天)/,
};

function nodeAt(parsed: ParsedContract, offset: number) {
  return parsed.tree.clauses.find(
    (c) => offset >= c.startOffset && offset < c.startOffset + c.text.length,
  );
}

function spanAt(parsed: ParsedContract, start: number, length: number) {
  const node = nodeAt(parsed, start);
  if (!node) return null;
  return {
    page: node.page,
    startOffset: start,
    endOffset: start + length,
    quote: parsed.raw.slice(start, start + length),
  };
}

/**
 * 在合同上跑规则，产出"确定性发现"。
 * 规则命中的证据都是 span（它本来就来自原文），因此这些发现自带 A 级证据；
 * LLM 的角色是判断"这条发现是否成立、方向是否正确"，而不是重新找位置。
 */
/**
 * 优先按章节标题定位，找不到再退回旧编号。
 * 这样同一份规则既能跑自造样本的 2–11 编号，也能跑 GF-2017-0201 的正式 1–20 编号。
 */
function clausesForRule(parsed: ParsedContract, rule: Rule) {
  for (const target of rule.targetClauses ?? []) {
    const node = parsed.tree.byNo.get(target.replace(/\s+/g, "").toLowerCase());
    if (node) return [node];
  }
  for (const title of rule.sectionTitles ?? []) {
    const normalized = title.replace(/\s+/g, "");
    const matches = parsed.tree.clauses.filter(
      (c) => c.sectionTitle && c.sectionTitle.replace(/\s+/g, "").includes(normalized),
    );
    if (matches.length > 0) {
      const firstSection = matches[0].section;
      return matches.filter((c) => c.section === firstSection);
    }
  }
  return parsed.tree.clauses.filter((c) => c.section === `第${rule.clause}条`);
}

export function scanContract(parsed: ParsedContract, rules: Rule[]): RuleHit[] {
  const hits: RuleHit[] = [];

  for (const rule of rules) {
    const nodes = clausesForRule(parsed, rule);
    if (nodes.length === 0) continue;

    const sectionStart = Math.min(...nodes.map((n) => n.startOffset));
    const sectionEnd = Math.max(...nodes.map((n) => n.startOffset + n.text.length));
    const text = parsed.raw.slice(sectionStart, sectionEnd);

    const emit = (direction: Direction, claim: string, span: ReturnType<typeof spanAt>) => {
      if (!span) return;
      const node = nodeAt(parsed, span.startOffset);
      if (!node) return;
      const finding = Finding.parse({
        id: `F-${rule.id}`,
        ruleId: rule.id,
        clauseNo: node.no,
        claim,
        span,
        strength: STRENGTH[rule.severity],
      });
      hits.push({ rule, direction, finding });
    };

    if (rule.kind === "presence") {
      for (const pattern of rule.patterns ?? []) {
        const match = new RegExp(pattern).exec(text);
        if (!match) continue;
        emit("adverse", rule.claim, spanAt(parsed, sectionStart + match.index, match[0].length));
        break;
      }
      continue;
    }

    if (rule.kind === "absent") {
      const satisfied = (rule.require ?? []).some((p) => new RegExp(p).test(text));
      if (satisfied) continue;
      const fallback = rule.fallbackQuote ? new RegExp(rule.fallbackQuote).exec(text) : null;
      const span = fallback
        ? spanAt(parsed, sectionStart + fallback.index, fallback[0].length)
        : spanAt(parsed, sectionStart, Math.min(40, text.length));
      emit("adverse", rule.claim, span);
      continue;
    }

    // numeric
    const match = NUMBER_PATTERN[rule.unit!].exec(text);
    if (!match) continue;
    const value = Number(match[1]);
    const baseline = rule.baseline!;
    let direction: Direction | null = null;
    let claim = rule.claim;

    if (rule.deviation === "higher_is_risk" && value > baseline) direction = "adverse";
    if (rule.deviation === "lower_is_risk" && value < baseline) direction = "adverse";
    if (rule.deviation === "higher_is_better") {
      if (value > baseline) direction = "protection";
      else if (value < baseline) {
        direction = "adverse";
        claim = rule.claimWhenAdverse ?? rule.claim;
      }
    }
    if (!direction) continue;

    emit(direction, claim.replace(/\{value\}/g, String(value)), spanAt(parsed, sectionStart + match.index, match[0].length));
  }

  return hits;
}
