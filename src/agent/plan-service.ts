import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { panelConfig } from "../llm/config";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";
import { loadSources } from "../sources/load";
import { buildReviewPlan, buildReviewRequest, makePlanId } from "./plan";
import { savePlan, type PlanRecord } from "./plan-store";
import { filterHitsByFocus, normalizeFocus, type Focus } from "./focus";

export const PLAN_TTL_MS = 15 * 60 * 1000;

export class PlanServiceError extends Error {
  constructor(
    public readonly code: "NO_RISK_HITS",
    message: string,
  ) {
    super(message);
    this.name = "PlanServiceError";
  }
}

/** 计划预览只做解析/扫描/来源组装，绝不调用模型。 */
export function createPlanForContract(
  contractPath: string,
  options: { now?: Date; dir?: string; ttlMs?: number; focus?: unknown } = {},
): PlanRecord {
  const now = options.now ?? new Date();
  const generatedAt = now.toISOString();
  const focus: Focus[] = normalizeFocus(options.focus);
  const absPath = resolve(contractPath);
  const parsed = parseContract(readFileSync(absPath, "utf8"));
  const allHits = scanContract(parsed, loadRules("rules/base.yaml"));
  const hits = filterHitsByFocus(
    allHits.filter((h) => h.direction === "adverse"),
    focus,
  );
  if (hits.length === 0) {
    throw new PlanServiceError("NO_RISK_HITS", "所选方向没有命中可审查的风险规则；换一个方向或全选");
  }
  const panel = panelConfig();
  const sources = loadSources();
  const planId = makePlanId(generatedAt, parsed.contentHash);
  const requestId = `REQ-${planId}`;

  const request = buildReviewRequest({
    parsed,
    contractFile: basename(absPath),
    hits,
    panel,
    sources,
    generatedAt,
    planId,
    requestId,
    focus,
  });
  const plan = buildReviewPlan({
    parsed,
    contractFile: basename(absPath),
    hits,
    panel,
    sources,
    generatedAt,
    planId,
    requestId,
    focus,
  });

  const record: PlanRecord = {
    version: 1,
    plan,
    request,
    contractFile: basename(absPath),
    contractHash: parsed.contentHash,
    contractPath: absPath,
    createdAt: generatedAt,
    expiresAt: new Date(now.getTime() + (options.ttlMs ?? PLAN_TTL_MS)).toISOString(),
    status: "pending",
  };
  savePlan(record, options.dir);
  return record;
}
