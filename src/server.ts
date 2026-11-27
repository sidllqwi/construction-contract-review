import { createServer } from "node:http";
import { exec, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildReportData } from "./review/data";
import { readProgress, updateProgress } from "./agent/progress";
import { checkModels, readLastCheck } from "./agent/model-check";
import { panelConfig } from "./llm/config";
import { renderPage } from "./web/page-v2";
import { parseContract } from "./parse/contract";
import {
  PlanStoreError,
  assertPlanUsable,
  consumePlan,
  latestPendingPlan,
  readPlan,
} from "./agent/plan-store";
import { createPlanForContract, PlanServiceError } from "./agent/plan-service";
import { storeUploadedContract, UploadError } from "./agent/contract-upload";
import { FocusError } from "./agent/focus";

const port = Number(process.env.PORT ?? 4399);
let activeContractPath = process.argv[2] ?? "samples/合同-GF2017改编-含埋伏.md";
let activeReview: ChildProcess | null = null;

function readJsonBody(
  req: import("node:http").IncomingMessage,
  maxChars = 10_000,
): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, reject) => {
    let raw = "";
    let tooLarge = false;
    req.on("data", (chunk) => {
      raw = `${raw}${String(chunk)}`;
      if (raw.length > maxChars) {
        tooLarge = true;
        raw = raw.slice(0, maxChars);
      }
    });
    req.on("end", () => {
      if (tooLarge) return reject(new Error("请求体超过限制"));
      if (!raw) return resolveBody({});
      try {
        resolveBody(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        reject(new Error("请求体不是合法 JSON"));
      }
    });
    req.on("error", reject);
  });
}

function currentContractHash(): string {
  return parseContract(readFileSync(resolve(activeContractPath), "utf8")).contentHash;
}

function planPayload(record: ReturnType<typeof readPlan>) {
  return {
    ok: true,
    plan: record.plan,
    request: record.request,
    contract: {
      file: record.contractFile,
      hash: record.contractHash,
      pages: record.request.contract.pages,
      clauses: record.request.contract.clauses,
    },
    expiresAt: record.expiresAt,
    status: record.status,
  };
}

function startReview(planId: string): { ok: boolean; message: string; code?: string } {
  if (activeReview) return { ok: false, message: "已有审查进程在跑，等它结束", code: "REVIEW_ACTIVE" };
  const tsxCli = resolve("node_modules/tsx/dist/cli.mjs");
  const reviewScript = resolve("src/agent/review.ts");
  if (!existsSync(tsxCli)) return { ok: false, message: "找不到 tsx；先 npm install", code: "TSX_MISSING" };

  let record;
  let hash: string;
  try {
    record = readPlan(planId);
    hash = currentContractHash();
    assertPlanUsable(record, hash);
  } catch (error) {
    const code = error instanceof PlanStoreError ? error.code : "PLAN_INVALID";
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      code,
    };
  }

  // 消费在 spawn 之前完成：重复点击、并发请求、过期计划都在这里被挡住。
  try {
    consumePlan(planId, hash);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof PlanStoreError ? error.code : "PLAN_CONSUME_FAILED",
    };
  }

  updateProgress({
    status: "running",
    stage: "starting",
    message: "已确认计划，启动审查进程",
    total: record.plan.estimated.calls,
    done: 0,
    errors: [],
    runId: undefined,
    startedAt: new Date().toISOString(),
  });

  let stderr = "";
  let child: ChildProcess;
  try {
    child = spawn(process.execPath, [tsxCli, reviewScript, record.contractPath, `--planId=${planId}`], {
      cwd: process.cwd(),
      env: { ...process.env, NO_OPEN: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    updateProgress({ status: "failed", stage: "failed", message: `启动失败：${error instanceof Error ? error.message : String(error)}` });
    return { ok: false, message: `启动失败：${error instanceof Error ? error.message : String(error)}`, code: "SPAWN_FAILED" };
  }
  activeReview = child;
  child.stdout?.on("data", () => {});
  child.stderr?.on("data", (chunk) => {
    stderr = `${stderr}${String(chunk)}`.slice(-500);
  });
  child.on("error", (error) => {
    activeReview = null;
    updateProgress({ status: "failed", stage: "failed", message: `启动失败：${error.message}` });
  });
  child.on("exit", (code) => {
    activeReview = null;
    if (code !== 0) {
      updateProgress({
        status: "failed",
        stage: "failed",
        message: `审查进程退出 ${code ?? "?"}${stderr ? `：${stderr.trim()}` : ""}`,
      });
    }
  });
  return { ok: true, message: "审查已启动" };
}

function loadPage(): { html: string; json: string } {
  const data = buildReportData(activeContractPath);
  return { html: renderPage(data), json: JSON.stringify(data) };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

  try {
    if (url.pathname === "/api/model-check") {
      if (req.method === "GET") {
        const last = readLastCheck();
        const panel = panelConfig();
        const backups = {
          clause: panel.clauseBackup?.model ?? null,
          devil: panel.devilBackup?.model ?? null,
        };
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify(last ? { ...last, backups } : { ok: false, error: "尚未测试", backups }));
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "只接受 GET / POST" }));
        return;
      }
      try {
        const body = await readJsonBody(req);
        const role = body.role;
        const backup = body.backup;
        if (role !== undefined && role !== "clause" && role !== "devil") {
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "role 只能是 clause 或 devil" }));
          return;
        }
        if (backup !== undefined && typeof backup !== "boolean") {
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "backup 必须是 boolean" }));
          return;
        }
        const result = await checkModels(role, backup === true);
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
        );
      }
      return;
    }
    if (url.pathname === "/api/progress") {
      const progress = readProgress();
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(progress ?? { status: "idle", stage: "starting", message: "尚未运行", total: 0, done: 0, errors: [] }));
      return;
    }
    if (url.pathname === "/api/contract/upload") {
      if (req.method !== "POST") {
        res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, message: "只接受 POST" }));
        return;
      }
      if (activeReview) {
        res.writeHead(409, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, message: "审查运行中，不能切换合同", code: "REVIEW_ACTIVE" }));
        return;
      }
      try {
        const body = await readJsonBody(req, 1_200_000);
        if (typeof body.filename !== "string" || typeof body.text !== "string") {
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, message: "需要 filename 和 text", code: "UPLOAD_BAD_REQUEST" }));
          return;
        }
        const uploaded = storeUploadedContract(body.filename, body.text);
        activeContractPath = uploaded.contractPath;
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(
          JSON.stringify({
            ok: true,
            contract: {
              file: uploaded.contractFile,
              hash: uploaded.hash,
              pages: uploaded.pages,
              clauses: uploaded.clauses,
              bytes: uploaded.bytes,
            },
          }),
        );
      } catch (error) {
        const tooLarge = error instanceof Error && error.message.includes("请求体超过限制");
        const uploadError = error instanceof UploadError;
        res.writeHead(tooLarge ? 413 : uploadError ? 400 : 500, { "content-type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            ok: false,
            message: error instanceof Error ? error.message : String(error),
            code: tooLarge ? "UPLOAD_TOO_LARGE_BODY" : uploadError ? error.code : "UPLOAD_FAILED",
          }),
        );
      }
      return;
    }
    if (url.pathname === "/api/review/plan") {
      if (req.method === "POST") {
        let body: Record<string, unknown> = {};
        try {
          body = await readJsonBody(req);
        } catch (error) {
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, message: error instanceof Error ? error.message : String(error), code: "PLAN_BAD_BODY" }));
          return;
        }
        try {
          const record = createPlanForContract(activeContractPath, { focus: body.focus });
          res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(JSON.stringify(planPayload(record)));
        } catch (error) {
          const domainError = error instanceof FocusError || error instanceof PlanServiceError;
          res.writeHead(domainError ? 400 : 500, { "content-type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              ok: false,
              message: error instanceof Error ? error.message : String(error),
              code: domainError ? error.code : "PLAN_CREATE_FAILED",
            }),
          );
        }
        return;
      }
      if (req.method !== "GET") {
        res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "只接受 GET / POST" }));
        return;
      }
      try {
        const requested = url.searchParams.get("planId");
        const record = requested ? readPlan(requested) : latestPendingPlan(currentContractHash());
        if (!record) {
          res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(JSON.stringify({ ok: false, message: "还没有待确认的审查计划" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify(planPayload(record)));
      } catch (error) {
        res.writeHead(error instanceof PlanStoreError ? 404 : 500, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error), code: error instanceof PlanStoreError ? error.code : "PLAN_READ_FAILED" }));
      }
      return;
    }
    if (url.pathname === "/api/review/start") {
      if (req.method !== "POST") {
        res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, message: "只接受 POST" }));
        return;
      }
      const body = await readJsonBody(req);
      if (typeof body.planId !== "string" || !body.planId.trim()) {
        res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, message: "必须先确认审查计划，缺少 planId", code: "PLAN_ID_REQUIRED" }));
        return;
      }
      const result = startReview(body.planId.trim());
      res.writeHead(result.ok ? 202 : 409, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(result));
      return;
    }
    const evidenceMatch = url.pathname.match(/^\/runs\/([A-Za-z0-9-]+)\/evidence-pack\.(json|md)$/);
    if (evidenceMatch) {
      const [, runId, ext] = evidenceMatch;
      const path = resolve("out/runs", runId, `evidence-pack.${ext}`);
      if (!existsSync(path)) {
        res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, message: "该 run 还没有导出证据包；先跑 npm run evidence" }));
        return;
      }
      res.writeHead(200, {
        "content-type": ext === "json" ? "application/json; charset=utf-8" : "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="${runId}-evidence-pack.${ext}"`,
        "cache-control": "no-store",
      });
      res.end(readFileSync(path));
      return;
    }
    if (url.pathname === "/api/data") {
      const { json } = loadPage(); // 每次请求都重新解析，避免看旧结果
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(json);
      return;
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const { html } = loadPage();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(html);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  } catch (error) {
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end(error instanceof Error ? error.message : String(error));
  }
});

server.listen(port, "127.0.0.1", () => {
  const address = `http://127.0.0.1:${port}`;
  console.log(`审查台已启动：${address}`);
  console.log(`合同：${activeContractPath}（刷新页面即重新解析，不缓存）`);
  if (process.platform === "win32" && !process.env.NO_OPEN) {
    exec(`start "" "${address}"`);
  }
});
