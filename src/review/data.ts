import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseContract } from "../parse/contract";
import { loadRules, scanContract } from "../rules/scan";
import { citationsForRule } from "../sources/citations";
import { loadSources } from "../sources/load";
import {
  ReviewReport,
  ReviewRun,
  RevisionSuggestion,
  type ReviewFinding,
  type RevisionSuggestion as RevisionSuggestionType,
  type SourceCitation,
} from "../contracts/review";

export interface VoteView {
  vote: number;
  grade: string;
  weight: number;
  reason: string;
  quote?: string;
}

export interface CitationView extends SourceCitation {
  title: string;
}

export interface FindingView {
  id: string;
  ruleId: string;
  title: string;
  claim: string;
  baselineRef: string;
  severity: "critical" | "major" | "minor";
  direction: "adverse" | "protection";
  page: number;
  clauseNo: string;
  startOffset: number;
  endOffset: number;
  quote: string;
  sourceCitations: CitationView[];
  revision?: RevisionView;
  review?: {
    clauseVote?: VoteView;
    devilVote?: VoteView;
    score: number | null;
    decision: string;
    decisionReason?: string;
    hallucinations: number;
    errors: string[];
  };
}

export interface RevisionView {
  id: string;
  directions: string[];
  sideEffects: string[];
  requiresHumanReview: boolean;
  model: string;
  sourceCitations: CitationView[];
}

export interface PanelView {
  clause: { model: string; family: string };
  devil: { model: string; family: string };
  crossFamily: boolean;
}

export interface ReportData {
  file: string;
  hash: string;
  raw: string;
  pages: Array<{ page: number; startOffset: number; endOffset: number }>;
  clauses: Array<{ no: string; page: number; startOffset: number; endOffset: number }>;
  findings: FindingView[];
  sourceIndex: Array<{
    sourceId: string;
    title: string;
    issuer: string;
    version: string;
    effectiveFrom: string;
    url: string;
    tier: "mandatory" | "demonstration" | "industry";
  }>;
  review?: {
    panel: PanelView;
    generatedAt: string;
    runId?: string;
    stats?: {
      hits: number;
      voted: number;
      adopt: number;
      downgrade: number;
      drop: number;
      hold: number;
      hallucinations: number;
      calls: number;
      promptTokens: number;
    };
    evidencePack?: {
      path: string;
      missing: number;
      limitations: number;
      findings: number;
    };
  };
}

interface LegacyReviewFile {
  items: Array<Record<string, any>>;
  notes: Array<Record<string, any>>;
  panel: PanelView;
  generatedAt: string;
  contract?: { hash?: string };
}

function loadLegacyReview(hash: string): LegacyReviewFile | null {
  const candidates = [resolve(`out/review-${hash.slice(0, 12)}.json`), resolve("out/review.json")];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      return JSON.parse(readFileSync(path, "utf8")) as LegacyReviewFile;
    } catch {
      continue;
    }
  }
  return null;
}

/** 优先读 out/runs/<runId>/run.json；同一合同多次跑取最新一次 */
function loadLatestRun(hash: string): { run: ReviewRun; report: ReviewReport | null } | null {
  const runsDir = resolve("out/runs");
  if (!existsSync(runsDir)) return null;

  const candidates: Array<{ run: ReviewRun; report: ReviewReport | null }> = [];
  for (const name of readdirSync(runsDir)) {
    if (!name.startsWith("RUN-")) continue;
    const runPath = resolve(runsDir, name, "run.json");
    if (!existsSync(runPath)) continue;
    try {
      const run = ReviewRun.parse(JSON.parse(readFileSync(runPath, "utf8")));
      if (run.contractHash !== hash || run.status !== "succeeded") continue;
      let report: ReviewReport | null = null;
      const reportPath = resolve(runsDir, name, "report.json");
      if (existsSync(reportPath)) {
        try {
          report = ReviewReport.parse(JSON.parse(readFileSync(reportPath, "utf8")));
        } catch {
          report = null;
        }
      }
      candidates.push({ run, report });
    } catch {
      continue;
    }
  }

  candidates.sort((a, b) => {
    const byTime = (b.run.finishedAt ?? b.run.startedAt).localeCompare(a.run.finishedAt ?? a.run.startedAt);
    return byTime !== 0 ? byTime : b.run.runId.localeCompare(a.run.runId);
  });
  return candidates[0] ?? null;
}

/** revision pack 是派生文件；旧 run 没有它时，页面只显示原风险结论。 */
function loadRevisionSuggestions(runId: string): RevisionSuggestionType[] {
  const path = resolve("out/runs", runId, "revisions.json");
  if (!existsSync(path)) return [];
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { suggestions?: unknown };
    if (!Array.isArray(raw.suggestions)) return [];
    return raw.suggestions.flatMap((item) => {
      const parsed = RevisionSuggestion.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

const pickVote = (v: ReviewFinding["review"]["clauseVote"]): VoteView | undefined => {
  if (!v) return undefined;
  return {
    vote: v.vote,
    grade: v.grade,
    weight: v.weight,
    reason: v.reason,
    quote: v.evidence?.kind === "span" ? v.evidence.quote : undefined,
  };
};

const citationViews = (citations: SourceCitation[], titleById: Map<string, string>): CitationView[] =>
  citations.map((c) => ({ ...c, title: titleById.get(c.sourceId) ?? c.sourceId }));

export function buildReportData(
  contractPath = "samples/合同-GF2017改编-含埋伏.md",
  rulesPath = "rules/base.yaml",
): ReportData {
  const abs = resolve(contractPath);
  const parsed = parseContract(readFileSync(abs, "utf8"));
  const hits = scanContract(parsed, loadRules(resolve(rulesPath)));
  const sources = loadSources();
  const runBundle = loadLatestRun(parsed.contentHash);
  const titleById = new Map(
    (runBundle?.report?.sourceIndex ?? sources.docs.map((d) => ({
      sourceId: d.id,
      title: d.title,
    }))).map((s) => [s.sourceId, s.title]),
  );

  const legacy = loadLegacyReview(parsed.contentHash);
  const legacyMatches = legacy?.contract?.hash === parsed.contentHash;
  const legacyById = new Map<string, Record<string, any>>(
    legacyMatches && legacy ? legacy.items.map((i) => [String(i.findingId), i]) : [],
  );
  const runById = new Map<string, ReviewFinding>(
    runBundle ? runBundle.run.items.map((i) => [i.id, i]) : [],
  );
  const revisionsById = new Map<string, RevisionSuggestionType>(
    runBundle
      ? loadRevisionSuggestions(runBundle.run.runId).map((s) => [s.findingId, s])
      : [],
  );

  const findings = hits.map((hit) => {
    const runFinding = runById.get(hit.finding.id);
    const legacyItem = legacyById.get(hit.finding.id);
    const citations = runFinding
      ? citationViews(runFinding.sourceCitations, titleById)
      : citationViews(citationsForRule(hit.rule.id, sources), titleById);

    let review: FindingView["review"];
    if (runFinding) {
      review = {
        clauseVote: pickVote(runFinding.review.clauseVote),
        devilVote: pickVote(runFinding.review.devilVote),
        score: runFinding.review.score,
        decision: runFinding.review.decision,
        decisionReason: runFinding.review.decisionReason,
        hallucinations: runFinding.review.hallucinationCount,
        errors: runFinding.review.errors,
      };
    } else if (legacyItem) {
      const pick = (v: any): VoteView | undefined =>
        v
          ? {
              vote: v.vote,
              grade: v.grade,
              weight: v.weight,
              reason: v.reason,
              quote: v.evidence?.quote,
            }
          : undefined;
      review = {
        clauseVote: pick(legacyItem.clauseVote),
        devilVote: pick(legacyItem.devilVote),
        score: legacyItem.score,
        decision: legacyItem.decision,
        hallucinations: legacyItem.hallucinations,
        errors: legacyItem.errors ?? [],
      };
    }

    return {
      id: hit.finding.id,
      ruleId: hit.rule.id,
      title: hit.rule.title,
      claim: hit.finding.claim,
      baselineRef: hit.rule.baselineRef,
      severity: hit.rule.severity,
      direction: hit.direction,
      page: hit.finding.span!.page,
      clauseNo: hit.finding.clauseNo ?? "",
      startOffset: hit.finding.span!.startOffset,
      endOffset: hit.finding.span!.endOffset,
      quote: hit.finding.span!.quote,
      sourceCitations: citations,
      revision: (() => {
        const suggestion = revisionsById.get(hit.finding.id);
        return suggestion
          ? {
              id: suggestion.id,
              directions: suggestion.direction,
              sideEffects: suggestion.sideEffects,
              requiresHumanReview: suggestion.requiresHumanReview,
              model: suggestion.model,
              sourceCitations: citationViews(suggestion.sourceCitations, titleById),
            }
          : undefined;
      })(),
      review,
    };
  });

  let reviewMeta: ReportData["review"];
  if (runBundle) {
    const { run, report } = runBundle;
    const clauseFamily = run.models.families.clause ?? "";
    const devilFamily = run.models.families.devil ?? "";
    const evidencePackPath = resolve("out/runs", run.runId, "evidence-pack.json");
    let evidencePack: NonNullable<ReportData["review"]>["evidencePack"];
    if (existsSync(evidencePackPath)) {
      try {
        const pack = JSON.parse(readFileSync(evidencePackPath, "utf8")) as {
          missing?: unknown;
          limitations?: unknown;
          findings?: unknown;
        };
        evidencePack = {
          path: `runs/${run.runId}/evidence-pack.json`,
          missing: Array.isArray(pack.missing) ? pack.missing.length : 0,
          limitations: Array.isArray(pack.limitations) ? pack.limitations.length : 0,
          findings: Array.isArray(pack.findings) ? pack.findings.length : 0,
        };
      } catch {
        evidencePack = undefined;
      }
    }
    reviewMeta = {
      panel: {
        clause: { model: run.models.clause, family: clauseFamily },
        devil: { model: run.models.devil, family: devilFamily },
        crossFamily: clauseFamily !== devilFamily,
      },
      generatedAt: run.finishedAt ?? run.startedAt,
      runId: run.runId,
      stats: run.stats,
      evidencePack,
    };
  } else if (legacyMatches && legacy) {
    reviewMeta = { panel: legacy.panel, generatedAt: legacy.generatedAt };
  }

  return {
    file: basename(abs),
    hash: parsed.contentHash,
    raw: parsed.raw,
    pages: parsed.pages,
    clauses: parsed.tree.clauses.map((c) => ({
      no: c.no,
      page: c.page,
      startOffset: c.startOffset,
      endOffset: c.startOffset + c.text.length,
    })),
    findings,
    sourceIndex:
      runBundle?.report?.sourceIndex ??
      sources.docs.map((d) => ({
        sourceId: d.id,
        title: d.title,
        issuer: d.issuer,
        version: d.version,
        effectiveFrom: d.effectiveFrom,
        url: d.url,
        tier: d.tier,
      })),
    review: reviewMeta,
  };
}
