import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { ReviewPlan, ReviewRequest } from "../contracts/review";

const PLAN_ID_RE = /^PLAN-[A-Za-z0-9-]{1,80}$/;

export interface PlanRecord {
  version: 1;
  plan: ReviewPlan;
  request: ReviewRequest;
  contractFile: string;
  contractHash: string;
  contractPath: string;
  createdAt: string;
  expiresAt: string;
  status: "pending" | "consumed";
  consumedAt?: string;
  runId?: string;
}

export class PlanStoreError extends Error {
  constructor(
    public readonly code:
      | "PLAN_INVALID_ID"
      | "PLAN_NOT_FOUND"
      | "PLAN_INVALID"
      | "PLAN_EXPIRED"
      | "PLAN_USED"
      | "PLAN_CONTRACT_MISMATCH",
    message: string,
  ) {
    super(message);
    this.name = "PlanStoreError";
  }
}

function assertPlanId(planId: string): string {
  if (!PLAN_ID_RE.test(planId)) throw new PlanStoreError("PLAN_INVALID_ID", "planId 格式不合法");
  return planId;
}

export function planDir(dir = "out/plans"): string {
  return resolve(dir);
}

function planPath(planId: string, dir = "out/plans"): string {
  const safeId = assertPlanId(planId);
  const root = planDir(dir);
  const path = resolve(root, `${safeId}.json`);
  if (!path.startsWith(`${root}${sep}`)) throw new PlanStoreError("PLAN_INVALID_ID", "planId 越界");
  return path;
}

function writeAtomic(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  renameSync(tmp, path);
}

export function savePlan(record: PlanRecord, dir = "out/plans"): void {
  const request = ReviewRequest.parse(record.request);
  const plan = ReviewPlan.parse(record.plan);
  if (plan.requestId !== request.requestId) {
    throw new PlanStoreError("PLAN_INVALID", "plan.requestId 与 request.requestId 不一致");
  }
  if (plan.planId !== record.plan.planId) {
    throw new PlanStoreError("PLAN_INVALID", "record.plan.planId 不一致");
  }
  const root = planDir(dir);
  mkdirSync(root, { recursive: true });
  writeAtomic(planPath(record.plan.planId, dir), record);
}

export function readPlan(planId: string, dir = "out/plans"): PlanRecord {
  const path = planPath(planId, dir);
  if (!existsSync(path)) throw new PlanStoreError("PLAN_NOT_FOUND", "找不到这个审查计划");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new PlanStoreError("PLAN_INVALID", "计划文件不是合法 JSON");
  }
  if (!raw || typeof raw !== "object") throw new PlanStoreError("PLAN_INVALID", "计划文件结构不对");
  const record = raw as Partial<PlanRecord>;
  if (record.version !== 1) throw new PlanStoreError("PLAN_INVALID", "计划版本不支持");
  if (typeof record.contractFile !== "string" || typeof record.contractHash !== "string") {
    throw new PlanStoreError("PLAN_INVALID", "计划缺少合同信息");
  }
  if (typeof record.contractPath !== "string" || typeof record.createdAt !== "string" || typeof record.expiresAt !== "string") {
    throw new PlanStoreError("PLAN_INVALID", "计划缺少路径或时间信息");
  }
  if (record.status !== "pending" && record.status !== "consumed") {
    throw new PlanStoreError("PLAN_INVALID", "计划状态不合法");
  }
  const plan = ReviewPlan.safeParse(record.plan);
  const request = ReviewRequest.safeParse(record.request);
  if (!plan.success || !request.success) throw new PlanStoreError("PLAN_INVALID", "计划契约校验失败");
  if (plan.data.planId !== planId) throw new PlanStoreError("PLAN_INVALID", "planId 与文件不一致");
  if (plan.data.requestId !== request.data.requestId) {
    throw new PlanStoreError("PLAN_INVALID", "plan 与 request 的 requestId 不一致");
  }
  if (request.data.contract.hash !== record.contractHash) {
    throw new PlanStoreError("PLAN_INVALID", "计划合同 hash 不一致");
  }
  return { ...record, plan: plan.data, request: request.data } as PlanRecord;
}

export function assertPlanUsable(record: PlanRecord, contractHash: string, now = new Date()): void {
  if (record.contractHash !== contractHash) {
    throw new PlanStoreError("PLAN_CONTRACT_MISMATCH", "合同内容已经变化，请重新生成计划");
  }
  if (record.status !== "pending") throw new PlanStoreError("PLAN_USED", "这个计划已经启动过，请重新生成");
  if (!Number.isFinite(new Date(record.expiresAt).getTime()) || new Date(record.expiresAt).getTime() <= now.getTime()) {
    throw new PlanStoreError("PLAN_EXPIRED", "计划已过期，请重新生成");
  }
}

/** 只在启动前消费一次；写盘失败或计划被并发消费时，调用方必须停止启动。 */
export function consumePlan(planId: string, contractHash: string, runId?: string, dir = "out/plans"): PlanRecord {
  const record = readPlan(planId, dir);
  assertPlanUsable(record, contractHash);
  const next: PlanRecord = {
    ...record,
    status: "consumed",
    consumedAt: new Date().toISOString(),
    ...(runId ? { runId } : {}),
  };
  writeAtomic(planPath(planId, dir), next);
  return next;
}

export function latestPendingPlan(contractHash: string, dir = "out/plans"): PlanRecord | null {
  const root = planDir(dir);
  if (!existsSync(root)) return null;
  const candidates: PlanRecord[] = [];
  for (const name of readdirSync(root)) {
    if (!name.endsWith(".json") || !PLAN_ID_RE.test(name.slice(0, -5))) continue;
    try {
      const record = readPlan(name.slice(0, -5), dir);
      if (record.contractHash !== contractHash || record.status !== "pending") continue;
      if (new Date(record.expiresAt).getTime() <= Date.now()) continue;
      candidates.push(record);
    } catch {
      continue;
    }
  }
  candidates.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return candidates[0] ?? null;
}
