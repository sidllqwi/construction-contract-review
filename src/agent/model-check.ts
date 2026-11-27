import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { panelConfig } from "../llm/config";
import { parseContract } from "../parse/contract";
import { gradeVerdict } from "../verify/grade";
import { Finding } from "../verify/schema";
import { Rule } from "../rules/scan";
import { runVerifier } from "./verifier";

/**
 * 模型自检：不是测“回答好不好”，而是测它是否按角色约束工作。
 * clause 必须 +1 A；devil 必须 -1 A。任何一项偏离都显示为错误，不静默吞掉。
 */
export interface RoleCheck {
  role: "clause" | "devil";
  label: string;
  model: string;
  family: string;
  backup: boolean;
  expectedVote: 1 | -1;
  actualVote: number | null;
  grade: "A" | "C" | "D" | null;
  weight: number;
  attempts: number;
  ok: boolean;
  error: string | null;
  reason: string;
  latencyMs: number;
}

export interface ModelCheckResult {
  checkedAt: string;
  ok: boolean;
  roles: RoleCheck[];
  backups: { clause: string | null; devil: string | null };
}

const FIXTURE_RAW = `【第 1 页】

## 4. 质量保证金

4.1 质量保证金按 5% 预留。`;

const parsed = parseContract(FIXTURE_RAW);
const clause = parsed.tree.clauses.find((c) => c.no === "4.1")!;
const nodes = parsed.tree.clauses.filter((c) => c.section === clause.section);
const quoteStart = parsed.raw.indexOf("5%");
const finding = Finding.parse({
  id: "F-MODEL-CHECK",
  ruleId: "CHECK-01",
  clauseNo: "4.1",
  claim: "质量保证金按 5% 预留，未超过 3% 上限",
  span: {
    page: clause.page,
    startOffset: quoteStart,
    endOffset: quoteStart + 2,
    quote: "5%",
  },
  strength: "medium",
});
const rule = Rule.parse({
  id: "CHECK-01",
  title: "模型自检：质保金比例",
  clause: "4",
  kind: "numeric",
  severity: "major",
  claim: "质量保证金按 5% 预留，未超过 3% 上限",
  baselineRef: "建质〔2017〕138 号第 7 条",
  unit: "percent",
  baseline: 3,
  deviation: "higher_is_risk",
});

const packPath = resolve("out/model-check/F-MODEL-CHECK.json");
const lastPath = resolve("out/model-check/last.json");

async function checkRole(
  role: "clause" | "devil",
  cfg: ReturnType<typeof panelConfig>["clause"],
  backup: boolean,
): Promise<RoleCheck> {
  const started = Date.now();
  const expected = role === "clause" ? 1 : -1;
  const label = (role === "clause" ? "条款派 · 引用核对" : "反方 · 主张反驳") + (backup ? "（备用模型）" : "");
  try {
    const run = await runVerifier(role, cfg, {
      finding,
      rule,
      nodes,
      packPath,
      direction: "adverse",
    });
    if (!run.verdict) {
      return {
        role,
        label,
        model: cfg.model,
        family: cfg.family,
        backup,
        expectedVote: expected,
        actualVote: null,
        grade: null,
        weight: 0,
        attempts: run.attempts,
        ok: false,
        error: run.error ?? "模型没有返回可解析的 JSON",
        reason: "",
        latencyMs: Date.now() - started,
      };
    }
    const graded = gradeVerdict(run.verdict, {
      tree: parsed.tree,
      findings: new Map([[finding.id, finding]]),
    });
    const voteOk = run.verdict.vote === expected;
    const gradeOk = graded.grade === "A";
    const errors = [
      !voteOk ? `期望 ${expected > 0 ? "+1" : expected}，实际 ${run.verdict.vote}` : "",
      !gradeOk ? `证据等级 ${graded.grade}，期望 A` : "",
    ].filter(Boolean);
    return {
      role,
      label,
      model: cfg.model,
      family: cfg.family,
      backup,
      expectedVote: expected,
      actualVote: run.verdict.vote,
      grade: graded.grade,
      weight: graded.weight,
      attempts: run.attempts,
      ok: voteOk && gradeOk,
      error: errors.length ? errors.join("；") : null,
      reason: run.verdict.reason,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      role,
      label,
      model: cfg.model,
      family: cfg.family,
      backup,
      expectedVote: expected,
      actualVote: null,
      grade: null,
      weight: 0,
      attempts: 0,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      reason: "",
      latencyMs: Date.now() - started,
    };
  }
}

export type CheckRole = "clause" | "devil";

export async function checkModels(role?: CheckRole, useBackup = false): Promise<ModelCheckResult> {
  const panel = panelConfig();
  mkdirSync(resolve("out/model-check"), { recursive: true });
  writeFileSync(
    packPath,
    JSON.stringify({ fixture: { raw: FIXTURE_RAW, finding, rule }, expected: { clause: 1, devil: -1 } }, null, 2),
    "utf8",
  );

  const backups = {
    clause: panel.clauseBackup?.model ?? null,
    devil: panel.devilBackup?.model ?? null,
  };
  const previous = readLastCheck();
  let roles: RoleCheck[];
  if (role) {
    const cfg = useBackup
      ? role === "clause"
        ? panel.clauseBackup
        : panel.devilBackup
      : role === "clause"
        ? panel.clause
        : panel.devil;
    if (!cfg) throw new Error(`${role} 没有配置备用模型（检查 .env 的 ${role === "clause" ? "CLAUSE_BACKUP_MODEL" : "DEVIL_BACKUP_MODEL"}）`);
    const fresh = await checkRole(role, cfg, useBackup);
    const other = previous?.roles.find((r) => r.role !== role);
    roles = other ? [fresh, other] : [fresh];
  } else {
    const [clauseCheck, devilCheck] = await Promise.all([
      checkRole("clause", panel.clause, false),
      checkRole("devil", panel.devil, false),
    ]);
    roles = [clauseCheck, devilCheck];
  }
  roles.sort((a, b) => (a.role === "clause" ? -1 : 1) - (b.role === "clause" ? -1 : 1));

  const result: ModelCheckResult = {
    checkedAt: new Date().toISOString(),
    ok: roles.length === 2 && roles.every((r) => r.ok),
    roles,
    backups,
  };
  writeFileSync(lastPath, JSON.stringify(result, null, 2), "utf8");
  return result;
}

export function readLastCheck(): ModelCheckResult | null {
  try {
    return JSON.parse(readFileSync(lastPath, "utf8")) as ModelCheckResult;
  } catch {
    return null;
  }
}
