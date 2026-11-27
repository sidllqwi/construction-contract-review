import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ReviewPlan,
  ReviewReport,
  ReviewRequest,
  ReviewRun,
  assertContractAnchor,
  type ReviewFinding,
  type SourceCitation,
} from "./contracts/review";
import { parseContract } from "./parse/contract";
import { loadSources, findArticle } from "./sources/load";

/**
 * 证据包导出：把一个 run 的结论、合同锚、条文锚和现有 evidence/*.json 聚合成
 * 一个可下载的 JSON + 一份人读的 Markdown。
 *
 * 这里不生成新的法律结论，也不调用模型；只做确定性聚合和核验。
 */

interface SourceExcerpt {
  sourceId: string;
  title: string;
  issuer: string;
  docNo?: string;
  version: string;
  effectiveFrom: string;
  tier: "mandatory" | "demonstration" | "industry";
  url: string;
  snapshotHash: string;
  articleNo: string;
  articleText: string;
  articleNote?: string;
  citations: Array<Pick<SourceCitation, "quote" | "note" | "tier">>;
}

interface EvidenceFileRef {
  file: string;
  findingId: string;
  ruleId?: string;
  finding?: ReviewFinding;
  rule?: { id: string; title: string; baselineRef: string };
  section?: string;
  clauses?: unknown[];
  contentHash?: string;
  prompts?: unknown;
  raw?: unknown;
  graded?: unknown;
}

interface FindingBundle {
  id: string;
  ruleId: string;
  title: string;
  decision: ReviewFinding["review"]["decision"];
  score: number;
  contractAnchor: ReviewFinding["contractAnchor"];
  sourceCitations: SourceCitation[];
  evidenceFile: string | null;
  evidence: EvidenceFileRef | null;
  missing: string[];
  limitations: string[];
}

export interface EvidencePackBundle {
  schemaVersion: "evidence-pack-v0.1";
  generatedAt: string;
  runId: string;
  summary: ReviewRun["stats"];
  run: ReviewRun;
  report: ReviewReport | null;
  request: ReviewRequest | null;
  plan: ReviewPlan | null;
  contract: {
    file: string;
    hash: string;
    pages: number;
    clauses: number;
    text: string;
    path: string;
  } | null;
  sources: SourceExcerpt[];
  findings: FindingBundle[];
  missing: string[];
  limitations: string[];
}

interface BuildOptions {
  runId?: string;
  /** 只用于提示，不参与路径解析 */
  contractPath?: string;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function sortedRuns(): string[] {
  const runsDir = resolve("out/runs");
  if (!existsSync(runsDir)) return [];
  const runs = readdirSync(runsDir)
    .filter((name) => name.startsWith("RUN-"))
    .map((name) => {
      const path = resolve(runsDir, name, "run.json");
      if (!existsSync(path)) return null;
      try {
        const run = ReviewRun.parse(readJson(path));
        return { id: run.runId, time: run.finishedAt ?? run.startedAt };
      } catch {
        return null;
      }
    })
    .filter((x): x is { id: string; time: string } => Boolean(x));
  runs.sort((a, b) => b.time.localeCompare(a.time) || b.id.localeCompare(a.id));
  return runs.map((r) => r.id);
}

export function latestRunId(): string {
  const runId = sortedRuns()[0];
  if (!runId) throw new Error("out/runs 下没有可导出的 run；先跑 npm run review 或 npm run run:rebuild");
  return runId;
}

function readOptional<T>(path: string, parse: (value: unknown) => T): T | null {
  if (!existsSync(path)) return null;
  try {
    return parse(readJson(path));
  } catch {
    return null;
  }
}

function findContractPath(run: ReviewRun, request: ReviewRequest | null, hint?: string): string | null {
  const candidates: string[] = [];
  if (hint) candidates.push(resolve(hint));
  const fileName = request?.contract.file;
  if (fileName) {
    candidates.push(resolve("samples", fileName));
    candidates.push(resolve("out/uploads", run.contractHash, fileName));
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const uploadDir = resolve("out/uploads", run.contractHash);
  if (existsSync(uploadDir)) {
    for (const name of readdirSync(uploadDir)) {
      const path = resolve(uploadDir, name);
      if (existsSync(path) && /\.(md|markdown|txt)$/i.test(name)) return path;
    }
  }
  return null;
}

function evidenceFileFor(runDir: string, findingId: string): string | null {
  const candidate = resolve(runDir, "evidence", `${findingId}.json`);
  return existsSync(candidate) ? candidate : null;
}

function sourceExcerpts(findings: ReviewFinding[], sources: ReturnType<typeof loadSources>): {
  sources: SourceExcerpt[];
  missing: string[];
} {
  const map = new Map<string, SourceExcerpt>();
  const missing: string[] = [];

  for (const finding of findings) {
    for (const citation of finding.sourceCitations) {
      const key = `${citation.sourceId}:${citation.articleNo}`;
      if (map.has(key)) {
        map.get(key)!.citations.push({ quote: citation.quote, note: citation.note, tier: citation.tier });
        continue;
      }
      const doc = sources.byId.get(citation.sourceId);
      if (!doc) {
        missing.push(`${finding.id}: 找不到依据源 ${citation.sourceId}`);
        continue;
      }
      const article = findArticle(doc, citation.articleNo);
      if (!article) {
        missing.push(`${finding.id}: ${citation.sourceId} 没有第 ${citation.articleNo} 条`);
        continue;
      }
      map.set(key, {
        sourceId: doc.id,
        title: doc.title,
        issuer: doc.issuer,
        docNo: doc.docNo,
        version: doc.version,
        effectiveFrom: doc.effectiveFrom,
        tier: doc.tier,
        url: doc.url,
        snapshotHash: doc.snapshotHash,
        articleNo: article.no,
        articleText: article.text,
        articleNote: article.note,
        citations: [{ quote: citation.quote, note: citation.note, tier: citation.tier }],
      });
    }
  }

  return { sources: [...map.values()], missing };
}

export function buildEvidencePack(options: BuildOptions = {}): EvidencePackBundle {
  const runId = options.runId ?? latestRunId();
  const runDir = resolve("out/runs", runId);
  const runPath = resolve(runDir, "run.json");
  if (!existsSync(runPath)) throw new Error(`找不到 ${runPath}`);

  const run = ReviewRun.parse(readJson(runPath));
  const report = readOptional(resolve(runDir, "report.json"), (v) => ReviewReport.parse(v));
  const request = readOptional(resolve(runDir, "request.json"), (v) => ReviewRequest.parse(v));
  const plan = readOptional(resolve(runDir, "plan.json"), (v) => ReviewPlan.parse(v));
  const sources = loadSources();
  const missing: string[] = [];

  const contractPath = findContractPath(run, request, options.contractPath);
  let contract: EvidencePackBundle["contract"] = null;
  if (contractPath) {
    try {
      const parsed = parseContract(readFileSync(contractPath, "utf8"));
      if (parsed.contentHash !== run.contractHash) {
        missing.push(`合同 hash 不一致：run=${run.contractHash.slice(0, 12)}，文件=${parsed.contentHash.slice(0, 12)}`);
      } else {
        for (const item of run.items) {
          try {
            assertContractAnchor(item.contractAnchor, parsed.raw);
          } catch (error) {
            missing.push(`${item.id}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        contract = {
          file: basename(contractPath),
          hash: parsed.contentHash,
          pages: parsed.pages.length,
          clauses: parsed.tree.clauses.length,
          text: parsed.raw,
          path: contractPath,
        };
      }
    } catch (error) {
      missing.push(`合同原文读取失败：${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    missing.push("找不到合同原文；合同锚仍保留，但无法在本包内重新切回原文");
  }

  const excerpts = sourceExcerpts(run.items, sources);
  missing.push(...excerpts.missing);

  const findings: FindingBundle[] = run.items.map((item) => {
    const localMissing: string[] = [];
    const localLimitations: string[] = [];
    const evidencePath = evidenceFileFor(runDir, item.id);
    let evidence: EvidenceFileRef | null = null;
    if (evidencePath) {
      try {
        const raw = readJson(evidencePath) as Record<string, unknown>;
        evidence = {
          file: `evidence/${item.id}.json`,
          findingId: item.id,
          ruleId: typeof raw.rule === "object" && raw.rule && "id" in raw.rule ? String((raw.rule as { id?: unknown }).id) : item.ruleId,
          finding: item,
          rule: raw.rule as EvidenceFileRef["rule"],
          section: typeof raw.section === "string" ? raw.section : undefined,
          clauses: Array.isArray(raw.clauses) ? raw.clauses : undefined,
          contentHash: typeof raw.contentHash === "string" ? raw.contentHash : undefined,
          prompts: raw.prompts,
          raw: raw.raw,
          graded: raw.graded,
        };
        const missingEvidenceFields = [
          !raw.prompts ? "prompts" : null,
          !raw.raw ? "raw" : null,
          !raw.graded ? "graded" : null,
        ].filter((field): field is string => Boolean(field));
        if (missingEvidenceFields.length) {
          localLimitations.push(`证据文件缺少 ${missingEvidenceFields.join("/")}`);
        }
      } catch (error) {
        localMissing.push(`证据文件读取失败：${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      localMissing.push("没有 evidence/<findingId>.json；本结论只有 run.json 中的票与理由");
    }

    if (item.sourceCitations.length === 0) {
      localMissing.push("没有已核验条文锚；按规则只能 downgrade/hold，不能 adopt");
    }
    if (item.review.decision === "adopt" && item.sourceCitations.length === 0) {
      localMissing.push("adopt 却无条文锚：违反产品不变量");
    }

    missing.push(...localMissing.map((m) => `${item.id}: ${m}`));

    return {
      id: item.id,
      ruleId: item.ruleId,
      title: item.title,
      decision: item.review.decision,
      score: item.review.score,
      contractAnchor: item.contractAnchor,
      sourceCitations: item.sourceCitations,
      evidenceFile: evidencePath ? `evidence/${item.id}.json` : null,
      evidence,
      missing: localMissing,
      limitations: localLimitations,
    };
  });

  return {
    schemaVersion: "evidence-pack-v0.1",
    generatedAt: new Date().toISOString(),
    runId,
    summary: run.stats,
    run,
    report,
    request,
    plan,
    contract,
    sources: excerpts.sources,
    findings,
    missing,
    limitations: findings.flatMap((finding) => finding.limitations.map((item) => `${finding.id}: ${item}`)),
  };
}

const DECISION_LABEL: Record<string, string> = {
  adopt: "采纳",
  downgrade: "降级 · 待人工确认",
  drop: "丢弃",
  hold: "挂起",
};

function mdEscape(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export function renderEvidenceMarkdown(bundle: EvidencePackBundle): string {
  const lines: string[] = [];
  lines.push(`# 证据包 · ${bundle.runId}`);
  lines.push("");
  lines.push(`- 合同：${bundle.contract ? `${bundle.contract.file}（${bundle.contract.hash.slice(0, 12)}）` : "未找到原文"}`);
  lines.push(`- 生成时间：${bundle.generatedAt}`);
  lines.push(
    `- 判决：${bundle.summary.adopt} adopt / ${bundle.summary.downgrade} downgrade / ${bundle.summary.drop} drop / ${bundle.summary.hold} hold`,
  );
  lines.push(`- 料号：合同锚 ${bundle.findings.length} 条；条文锚 ${bundle.sources.length} 条；缺失项 ${bundle.missing.length} 条；限制 ${bundle.limitations.length} 条`);
  lines.push("");
  lines.push("## 结论与锚点");
  lines.push("");
  lines.push("| # | 规则 | 结论 | 合同原文 | 条文依据 |");
  lines.push("|---|---|---|---|---|");
  bundle.findings.forEach((finding, index) => {
    const citations = finding.sourceCitations
      .map((c) => `${c.sourceId} 第${c.articleNo}条`)
      .join("；") || "无";
    const quote = mdEscape(finding.contractAnchor.quote);
    lines.push(
      `| ${index + 1} | ${finding.ruleId} | ${DECISION_LABEL[finding.decision] ?? finding.decision}（${finding.score}） | ${quote} | ${citations} |`,
    );
  });
  lines.push("");
  lines.push("## 逐条证据");
  for (const finding of bundle.findings) {
    lines.push("");
    lines.push(`### ${finding.id} · ${finding.ruleId} · ${finding.title}`);
    lines.push("");
    lines.push(`- 结论：**${DECISION_LABEL[finding.decision] ?? finding.decision}**（score ${finding.score}）`);
    lines.push(
      `- 合同锚：第 ${finding.contractAnchor.clauseNo} 条，第 ${finding.contractAnchor.page} 页，offset ${finding.contractAnchor.startOffset}–${finding.contractAnchor.endOffset}`,
    );
    lines.push(`- 合同原文：${mdEscape(finding.contractAnchor.quote)}`);
    if (finding.sourceCitations.length) {
      lines.push("- 条文锚：");
      for (const citation of finding.sourceCitations) {
        lines.push(
          `  - ${citation.sourceId} 第 ${citation.articleNo} 条（${citation.version}，${citation.tier}）${citation.note ? `：${citation.note}` : ""}`,
        );
        lines.push(`    - 引文：${mdEscape(citation.quote)}`);
        lines.push(`    - 链接：${citation.url}`);
      }
    } else {
      lines.push("- 条文锚：**无**（不能作为 adopt 依据）");
    }
    lines.push(`- 证据文件：${finding.evidenceFile ?? "无"}`);
    if (finding.missing.length) {
      lines.push(`- 缺口：${finding.missing.join("；")}`);
    }
  }
  lines.push("");
  lines.push("## 依据源快照");
  lines.push("");
  for (const source of bundle.sources) {
    lines.push(`### ${source.sourceId} 第 ${source.articleNo} 条`);
    lines.push("");
    lines.push(`- ${source.title}（${source.version}，${source.tier}）`);
    lines.push(`- 发布机关：${source.issuer}`);
    lines.push(`- 链接：${source.url}`);
    lines.push(`- snapshotHash：${source.snapshotHash}`);
    lines.push("");
    lines.push(source.articleText.trim());
    lines.push("");
  }
  if (bundle.missing.length) {
    lines.push("## 已知缺口");
    lines.push("");
    for (const item of bundle.missing) lines.push(`- ${item}`);
    lines.push("");
  }
  if (bundle.limitations.length) {
    lines.push("## 已知限制");
    lines.push("");
    for (const item of bundle.limitations) lines.push(`- ${item}`);
    lines.push("");
  }
  lines.push("> 本证据包只做文本锚点核对，不构成法律意见；adopt 项仍需结合项目事实判断。");
  lines.push("");
  return lines.join("\n");
}

export function exportEvidencePack(options: BuildOptions = {}): { jsonPath: string; mdPath: string; bundle: EvidencePackBundle } {
  const bundle = buildEvidencePack(options);
  const outDir = resolve("out/runs", bundle.runId);
  mkdirSync(outDir, { recursive: true });
  const jsonPath = resolve(outDir, "evidence-pack.json");
  const mdPath = resolve(outDir, "evidence-pack.md");
  writeFileSync(jsonPath, JSON.stringify(bundle, null, 2), "utf8");
  writeFileSync(mdPath, renderEvidenceMarkdown(bundle), "utf8");
  return { jsonPath, mdPath, bundle };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const runId = process.argv.find((arg) => arg.startsWith("--runId="))?.slice("--runId=".length);
  const contract = process.argv.find((arg) => arg.startsWith("--contract="))?.slice("--contract=".length);
  const result = exportEvidencePack({ runId, contractPath: contract });
  console.log(`证据包：${result.jsonPath}`);
  console.log(`人读版：${result.mdPath}`);
  console.log(
    `结论 ${result.bundle.summary.adopt} adopt / ${result.bundle.summary.downgrade} downgrade / ${result.bundle.summary.drop} drop / ${result.bundle.summary.hold} hold；缺口 ${result.bundle.missing.length}`,
  );
}
