import type { ReviewRequest } from "../contracts/review";
import type { RuleHit } from "../rules/scan";

export type Focus = ReviewRequest["focus"][number];

export class FocusError extends Error {
  constructor(
    public readonly code: "FOCUS_EMPTY" | "FOCUS_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "FocusError";
  }
}

/** 只列真正有规则可跑的方向；没有规则的方向不放进选择面板。 */
export const FOCUS_OPTIONS = [
  {
    value: "payment",
    label: "付款 / 价格",
    ruleIds: ["PAY-01", "PAY-03", "PRICE-01"],
  },
  {
    value: "settlement",
    label: "结算",
    ruleIds: ["SETTLE-01"],
  },
  {
    value: "schedule",
    label: "工期",
    ruleIds: ["TIME-02"],
  },
  {
    value: "change",
    label: "变更 / 计量",
    ruleIds: ["CHG-02", "QTY-01"],
  },
  {
    value: "claim",
    label: "索赔",
    ruleIds: ["CLM-01"],
  },
  {
    value: "warranty",
    label: "质保 / 保证金",
    ruleIds: ["PAY-03", "MISS-01"],
  },
  {
    value: "risk",
    label: "不可抗力 / 风险分担",
    ruleIds: ["RISK-01"],
  },
] as const satisfies ReadonlyArray<{ value: string; label: string; ruleIds: ReadonlyArray<string> }>;

export const DEFAULT_FOCUS: Focus[] = FOCUS_OPTIONS.map((o) => o.value) as Focus[];

const FOCUS_VALUES = new Set<string>(FOCUS_OPTIONS.map((o) => o.value));

export function normalizeFocus(input: unknown): Focus[] {
  if (input === undefined || input === null) return [...DEFAULT_FOCUS];
  if (!Array.isArray(input)) throw new FocusError("FOCUS_INVALID", "focus 必须是数组");
  if (input.length === 0) throw new FocusError("FOCUS_EMPTY", "至少选择一个审查方向");
  const result: Focus[] = [];
  for (const item of input) {
    if (typeof item !== "string" || !FOCUS_VALUES.has(item)) {
      throw new FocusError("FOCUS_INVALID", `不支持的审查方向：${String(item)}`);
    }
    if (!result.includes(item as Focus)) result.push(item as Focus);
  }
  return result;
}

export function filterHitsByFocus(hits: RuleHit[], focus: Focus[]): RuleHit[] {
  const selectedRules = new Set<string>(
    FOCUS_OPTIONS.filter((option) => focus.includes(option.value as Focus)).flatMap((option) => option.ruleIds),
  );
  return hits.filter((hit) => selectedRules.has(hit.rule.id));
}

export function focusLabels(focus: Focus[]): string[] {
  return FOCUS_OPTIONS.filter((option) => focus.includes(option.value as Focus)).map((option) => option.label);
}

export function focusExclusions(focus: Focus[]): string[] {
  const excluded = FOCUS_OPTIONS.filter((option) => !focus.includes(option.value as Focus)).map(
    (option) => option.label,
  );
  return excluded.length ? [`未选择方向：${excluded.join("、")}`] : [];
}
