import { ReviewPlan, ReviewRequest } from "../contracts/review";
import type { Panel } from "../llm/config";
import type { ParsedContract } from "../parse/contract";
import type { RuleHit } from "../rules/scan";
import { citationsForRule } from "../sources/citations";
import type { LoadedSources } from "../sources/load";
import { focusExclusions, type Focus } from "./focus";

export interface PlanInput {
  parsed: ParsedContract;
  contractFile: string;
  hits: RuleHit[];
  panel: Panel;
  sources: LoadedSources;
  generatedAt: string;
  planId: string;
  requestId: string;
  focus: Focus[];
  durationSecHint?: number;
}

/** 只做确定性计划：不调模型、不猜结论，规则和依据都来自本轮扫描。 */
export function buildReviewRequest(input: PlanInput): ReviewRequest {
  return ReviewRequest.parse({
    requestId: input.requestId,
    contract: {
      file: input.contractFile,
      hash: input.parsed.contentHash,
      pages: input.parsed.pages.length,
      clauses: input.parsed.tree.clauses.length,
    },
    sku: "risk_list",
    stance: "contractor",
    sourceMode: "builtin",
    sourceIds: input.sources.docs.map((d) => d.id),
    strictness: "with_demonstration",
    focus: input.focus,
    brief: "",
    outputFormat: "html_json",
    createdAt: input.generatedAt,
  });
}

export function buildReviewPlan(input: PlanInput): ReviewPlan {
  const sections = [...new Set(input.hits.map((h) => h.rule.clause))];
  const rulePacks = (sections.length ? sections : ["default"])
    .map((section) => {
      const rules = input.hits.filter((h) => h.rule.clause === section);
      return {
        id: `pack-${section}`,
        rules: rules.map((h) => h.rule.id),
        reason: rules.length ? `第 ${section} 条章节命中，进入双票核验` : "无命中规则的兜底包",
      };
    })
    .filter((p) => p.rules.length > 0);

  if (rulePacks.length === 0) {
    rulePacks.push({
      id: "pack-default",
      rules: input.hits.map((h) => h.rule.id),
      reason: "当前规则库扫描结果",
    });
  }

  const sourceArticles = new Map<string, Set<string>>();
  for (const hit of input.hits) {
    for (const citation of citationsForRule(hit.rule.id, input.sources)) {
      const articles = sourceArticles.get(citation.sourceId) ?? new Set<string>();
      articles.add(citation.articleNo);
      sourceArticles.set(citation.sourceId, articles);
    }
  }

  return ReviewPlan.parse({
    planId: input.planId,
    requestId: input.requestId,
    rulePacks,
    sources: [...sourceArticles.entries()].map(([sourceId, articles]) => ({
      sourceId,
      articles: [...articles].sort(),
    })),
    exclusions: ["发包人/中立立场（v0.1 未开放）", "完整 redline（v0.2）", "实时联网/MCP（v0.1 不接）", ...focusExclusions(input.focus)],
    modelRoles: {
      planner: "deterministic",
      clause: input.panel.clause.model,
      devil: input.panel.devil.model,
    },
    estimated: {
      calls: input.hits.length * 2,
      promptTokens: 0,
      durationSec: input.durationSecHint ?? (input.hits.length ? Math.max(60, input.hits.length * 35) : 0),
    },
    requiresConfirmation: true,
    createdBy: "deterministic",
    createdAt: input.generatedAt,
  });
}

export function makePlanId(generatedAt: string, contractHash: string): string {
  // 精确到毫秒，避免同一秒内重复点击生成同名计划覆盖前一个。
  const stamp = new Date(generatedAt).toISOString().replace(/[^0-9]/g, "").slice(0, 17);
  return `PLAN-${stamp}-${contractHash.slice(0, 8)}`;
}
