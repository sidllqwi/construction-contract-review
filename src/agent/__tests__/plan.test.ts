import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  PlanStoreError,
  assertPlanUsable,
  consumePlan,
  latestPendingPlan,
  readPlan,
  savePlan,
} from "../plan-store";
import { createPlanForContract, PlanServiceError } from "../plan-service";
import { FocusError } from "../focus";

const planDir = mkdtempSync(join(tmpdir(), "contract-review-plans-"));
const lifecycleDir = mkdtempSync(join(tmpdir(), "contract-review-plans-lifecycle-"));
// 计划有效期依赖真实时钟；用当前时间避免测试在固定时间点后变成“过期计划”。
const now = new Date();

afterAll(() => {
  rmSync(planDir, { recursive: true, force: true });
  rmSync(lifecycleDir, { recursive: true, force: true });
});

describe("ReviewPlan 计划确认", () => {
  const record = createPlanForContract("samples/合同-GF2017改编-含埋伏.md", { now, dir: planDir });

  it("计划是 deterministic，且不包含模型规划角色", () => {
    expect(record.plan.createdBy).toBe("deterministic");
    expect(record.plan.requiresConfirmation).toBe(true);
    expect(record.plan.modelRoles.planner).toBe("deterministic");
    expect(record.plan.planId).toMatch(/^PLAN-\d{17}-[a-f0-9]{8}$/);
  });

  it("计划如实列出规则包、来源和预计调用", () => {
    expect(record.request.contract).toMatchObject({ pages: 12, clauses: 33 });
    expect(record.plan.rulePacks.length).toBeGreaterThan(0);
    expect(record.plan.estimated.calls).toBe(18);
    expect(record.plan.estimated.durationSec).toBeGreaterThan(0);
    expect(record.plan.sources.map((s) => s.sourceId)).toContain("SRC-GF2017-0201");
    expect(record.plan.sources.find((s) => s.sourceId === "SRC-GF2017-0201")?.articles).toContain("1.13");
  });

  it("选择方向真的会过滤规则包和预计调用", () => {
    const payment = createPlanForContract("samples/合同-GF2017改编-含埋伏.md", {
      now: new Date(now.getTime() + 60_000),
      dir: planDir,
      focus: ["payment"],
    });
    expect(payment.request.focus).toEqual(["payment"]);
    expect(payment.plan.estimated.calls).toBe(6);
    expect(payment.plan.rulePacks.flatMap((p) => p.rules).sort()).toEqual(["PAY-01", "PAY-03", "PRICE-01"]);
    expect(payment.plan.sources.map((s) => s.sourceId)).toEqual(
      expect.arrayContaining(["SRC-GF2017-0201", "SRC-MOHURD-2017-138", "SRC-SME-PAY-2025", "SRC-SPC-2024-11"]),
    );
  });

  it("未命中的方向不生成可执行计划，非法方向直接拒绝", () => {
    expect(() =>
      createPlanForContract("samples/合同-GF2017改编-含埋伏.md", {
        now: new Date(now.getTime() + 120_000),
        dir: planDir,
        focus: ["claim"],
      }),
    ).toThrowError(PlanServiceError);
    expect(() =>
      createPlanForContract("samples/合同-GF2017改编-含埋伏.md", {
        now: new Date(now.getTime() + 180_000),
        dir: planDir,
        focus: ["not-a-focus"],
      }),
    ).toThrowError(FocusError);
  });

  it("计划能读回，且只能消费一次", () => {
    savePlan(record, lifecycleDir);
    const loaded = readPlan(record.plan.planId, lifecycleDir);
    expect(loaded.contractHash).toBe(record.contractHash);
    expect(latestPendingPlan(record.contractHash, lifecycleDir)?.plan.planId).toBe(record.plan.planId);

    const consumed = consumePlan(record.plan.planId, record.contractHash, undefined, lifecycleDir);
    expect(consumed.status).toBe("consumed");
    expect(latestPendingPlan(record.contractHash, lifecycleDir)).toBeNull();
    expect(() => consumePlan(record.plan.planId, record.contractHash, undefined, lifecycleDir)).toThrowError(
      /已经启动过/,
    );
  });

  it("合同 hash 不一致时拒绝启动", () => {
    const next = createPlanForContract("samples/合同-GF2017改编-含埋伏.md", {
      now: new Date("2026-11-27T04:10:00.000Z"),
      dir: planDir,
    });
    expect(() => assertPlanUsable(next, "0".repeat(64))).toThrowError(/合同内容已经变化/);
  });

  it("过期计划不能启动", () => {
    const base = createPlanForContract("samples/合同-GF2017改编-含埋伏.md", {
      now: new Date("2026-11-27T04:20:00.000Z"),
      dir: planDir,
      ttlMs: 1,
    });
    expect(() => assertPlanUsable(base, base.contractHash, new Date("2026-11-27T04:20:00.002Z"))).toThrowError(
      /计划已过期/,
    );
  });

  it("非法 planId 不能拼成路径读取", () => {
    expect(() => readPlan("../review", planDir)).toThrowError(PlanStoreError);
    expect(() => readPlan("PLAN-X/../x", planDir)).toThrowError(PlanStoreError);
  });

  it("重复保存/消费不会丢字段", () => {
    const copy = createPlanForContract("samples/合同-GF2017改编-含埋伏.md", {
      now: new Date("2026-11-27T04:30:00.000Z"),
      dir: planDir,
    });
    savePlan(copy, planDir);
    expect(readPlan(copy.plan.planId, planDir).request.requestId).toBe(copy.request.requestId);
  });
});
