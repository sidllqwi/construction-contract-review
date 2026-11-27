import type { ReportData } from "../review/data";
import { THEME_CSS } from "./theme";

const escape = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 原文高亮：偏移来自解析层，前端不重算。 */
function highlight(data: ReportData): string {
  const marks = data.findings
    .map((f) => ({ start: f.startOffset, end: f.endOffset, id: f.id }))
    .sort((a, b) => a.start - b.start);

  let cursor = 0;
  let html = "";
  for (const m of marks) {
    if (m.start < cursor) continue;
    html += decorate(escape(data.raw.slice(cursor, m.start)));
    html += `<mark id="m-${m.id}" data-f="${m.id}">${escape(data.raw.slice(m.start, m.end))}</mark>`;
    cursor = m.end;
  }
  html += decorate(escape(data.raw.slice(cursor)));
  return html;
}

const decorate = (escaped: string) =>
  escaped.replace(/【第\s*\d+\s*页】/g, (match) => `<span class="page-mark">${match}</span>`);

const SEVERITY_LABEL = { critical: "严重", major: "重要", minor: "提示" } as const;

const DECISION_LABEL: Record<string, string> = {
  adopt: "采纳",
  downgrade: "降级",
  drop: "丢弃",
  hold: "挂起",
  protection: "保护性条款",
  pending: "未投票",
};

function voteRow(label: string, v: { vote: number; grade: string; weight: number; reason: string } | undefined) {
  if (!v) {
    return `<div class="vote"><span class="who">${label}</span><span class="grade">未产出</span></div>`;
  }
  const num = v.vote > 0 ? "+1" : String(v.vote);
  const cls = v.vote > 0 ? "pos" : v.vote < 0 ? "neg" : "";
  return `<div class="vote"><span class="who">${label}</span><span class="num ${cls}">${num}</span><span class="grade">${v.grade} 级 · 权重 ${v.weight}</span></div>
    <div class="reason">${escape(v.reason)}</div>`;
}

const TIER_LABEL: Record<string, string> = { mandatory: "强制", demonstration: "示范", industry: "行业" };

function citationChips(citations: ReportData["findings"][number]["sourceCitations"]): string {
  if (citations.length === 0) {
    return `<p class="no-source">无已核验条文锚 · 不能作为采纳依据，只能待人工确认</p>`;
  }
  const notes = [...new Set(citations.map((c) => c.note).filter((n): n is string => !!n))];
  return `<div class="citations"><span class="cite-label">条文锚</span>${citations
    .map(
      (c) =>
        `<a class="cite tier-${c.tier}" href="${escape(c.url)}" target="_blank" rel="noreferrer" title="${escape(
          `${c.title} ${c.version} · 生效 ${c.effectiveFrom} · ${TIER_LABEL[c.tier] ?? c.tier}${c.note ? ` · ${c.note}` : ""}`,
        )}">第 ${escape(c.articleNo)} 条 · ${escape(c.title)}</a>`,
    )
    .join("")}${notes.map((n) => `<span class="cite-note">${escape(n)}</span>`).join("")}</div>`;
}

function revisionBlock(revision: NonNullable<ReportData["findings"][number]["revision"]>): string {
  return `<div class="revision">
    <div class="rev-head"><span>SKU-R2 · 修改方向</span><em>方向级，不生成完整条款</em></div>
    <ol>${revision.directions.map((d) => `<li>${escape(d)}</li>`).join("")}</ol>
    ${citationChips(revision.sourceCitations)}
    <p class="rev-side"><strong>副作用：</strong>${escape(revision.sideEffects.join("；"))}</p>
    <p class="rev-meta">需人工复核 · 生成器 ${escape(revision.model)}</p>
  </div>`;
}

function cards(data: ReportData): string {
  return data.findings
    .map((f, i) => {
      const dir = f.direction === "adverse" ? "adverse" : "protection";
      const review = f.review;
      const decision = review?.decision ?? (dir === "protection" ? "protection" : "pending");
      const decisionLabel = DECISION_LABEL[decision] ?? decision;
      const votes = review
        ? `${voteRow("条款派", review.clauseVote)}
           ${voteRow("反方", review.devilVote)}
           <div class="decision ${review.decision}">得分 ${review.score ?? "-"} · ${DECISION_LABEL[review.decision] ?? review.decision}${
             review.hallucinations ? ` · ${review.hallucinations} 张 D 票作废` : ""
           }</div>
           ${review.decisionReason ? `<div class="decision-reason">${escape(review.decisionReason)}</div>` : ""}
           ${
             review.errors.length
               ? `<ul class="errors">${review.errors.map((e) => `<li>${escape(e)}</li>`).join("")}</ul>`
               : ""
           }`
        : "";

      const evidenceSummary = [
        review ? "双票" : "未投票",
        `${f.sourceCitations.length} 条文锚`,
        f.revision ? "修改方向" : "",
      ].filter(Boolean).join(" · ");
      const score = review ? `得分 ${review.score ?? "-"} · ` : "";

      return `
      <article class="card ${dir} ${decision}" data-dir="${dir}" data-decision="${decision}" data-f="${f.id}">
        <header>
          <span class="idx">${i + 1}</span>
          <span class="rule">${escape(f.ruleId)}</span>
          <span class="pill sev-${f.severity}">${SEVERITY_LABEL[f.severity]}</span>
          <span class="pill dir-${dir}">${dir === "adverse" ? "不利" : "有利"}</span>
          <span class="stamp st-${decision}">${escape(decisionLabel)}</span>
          <button class="card-toggle" type="button" aria-expanded="false" title="展开这条发现的详情">展开 ＋</button>
        </header>
        <h3>${escape(f.title)}</h3>
        <div class="card-detail">
          <p class="claim">${escape(f.claim)}</p>
          <blockquote>${escape(f.quote)}</blockquote>
          <p class="meta">${score}第 ${escape(f.clauseNo)} 条 · 第 ${f.page} 页 · offset ${f.startOffset}–${f.endOffset}</p>
          <p class="basis">规则基线：${escape(f.baselineRef)}</p>
          ${review?.decisionReason && review.decision !== "adopt" ? `<p class="decision-reason card-reason">${escape(review.decisionReason)}</p>` : ""}
          ${!review ? `<p class="pending">${dir === "protection" ? "反向条款：规则判定有利，不进入投票" : "尚未运行投票 · 先用左侧计划启动审查"}</p>` : ""}
          <details class="fold">
            <summary><span>证据链</span><span class="fold-hint">${escape(evidenceSummary)}</span></summary>
            <div class="fold-body">
              ${citationChips(f.sourceCitations)}
              <div class="votes">${votes}</div>
              ${f.revision ? revisionBlock(f.revision) : ""}
            </div>
          </details>
        </div>
      </article>`;
    })
    .join("");
}

export function renderPage(data: ReportData): string {
  const adverse = data.findings.filter((f) => f.direction === "adverse").length;
  const protection = data.findings.length - adverse;
  const decided = data.findings.filter((f) => f.review);
  const stats = data.review?.stats;
  const adopted = stats?.adopt ?? decided.filter((f) => f.review!.decision === "adopt").length;
  const downgraded = stats?.downgrade ?? decided.filter((f) => f.review!.decision === "downgrade").length;
  const dropped = stats?.drop ?? decided.filter((f) => f.review!.decision === "drop").length;
  const held = stats?.hold ?? decided.filter((f) => f.review!.decision === "hold").length;
  const voted = stats?.voted ?? decided.length;
  const hits = data.findings.length;
  const hallucinations = stats?.hallucinations ?? decided.reduce((n, f) => n + (f.review!.hallucinations || 0), 0);
  const calls = stats?.calls;
  const panel = data.review?.panel;
  const evidence = data.review?.evidencePack;
  const runId = data.review?.runId;
  const totalForBar = Math.max(1, hits);
  const dist = (n: number, cls: string) => (n > 0 ? `<i class="${cls}" style="width:${(n / totalForBar) * 100}%"></i>` : "");
  const stat = (n: number | string, label: string, sub: string, cls: string) =>
    `<div class="stat" title="${label}：${sub}"><b class="n ${cls}">${n}</b><span class="l">${label}</span><span class="s">${sub}</span></div>`;
  const flow = (n: number, label: string, state: string) =>
    `<div class="flow-step ${state}" data-step="${n}"><b>0${n}</b>${label}</div>`;
  const statsExtra = [held ? `挂起 ${held}` : "", hallucinations ? `D 票 ${hallucinations}` : ""]
    .filter(Boolean)
    .join(" · ");
  const panelClause = panel?.clause.model ?? "未运行";
  const panelDevil = panel?.devil.model ?? "未运行";
  const crossFamily = panel ? (panel.crossFamily ? "跨家族" : "同族双实例，非跨家族") : "尚未运行";
  const payload = JSON.stringify(data).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>建筑合同审查助手 · ${escape(data.file)}</title>
<style>${THEME_CSS}</style>
</head>
<body>
<div class="app">
  <header class="topbar">
    <div class="brand-row">
      <div class="seal">审</div>
      <div class="brand">
        <div class="brand-title"><h1 title="证据核验切片 · 承包人立场 · 规则先找偏离，双实例核验，确定性加权">建筑合同审查助手</h1></div>
      </div>
      <div class="top-actions">
        <span class="mode-chip" title="${runId ? escape(runId) : "LOCAL · v0.1"}">${runId ? `RUN · ${escape(runId.slice(-8))}` : "LOCAL · v0.1"}</span>
        ${evidence ? `<a class="action-link" href="${escape(evidence.path)}" download>下载证据包 JSON</a>` : `<span class="mode-chip">证据包未生成</span>`}
        ${evidence ? `<span class="mode-chip">缺口 ${evidence.missing} · 限制 ${evidence.limitations}</span>` : ""}
      </div>
    </div>
    <div class="contract-row">
      <span class="contract-name" title="${escape(data.file)} · ${data.clauses.length} 条条款 / ${data.pages.length} 页 · ${hits} 条命中">${escape(data.file)}</span>
      <span class="hashchip" title="合同内容 sha256 前 12 位">HASH <b>${escape(data.hash.slice(0, 12))}</b></span>
    </div>
    <div class="dash">
      <div class="stats" title="已投票 ${voted}/${hits}">
        ${stat(hits, "命中", "规则层偏离", "ink")}
        ${stat(adopted, "采纳", "进入报告", "red")}
        ${stat(downgraded, "降级", "待人工确认", "amber")}
        ${stat(dropped, "丢弃", "被反方推翻", "gray")}
        ${statsExtra ? `<div class="stat-extra">${statsExtra}</div>` : ""}
        <div class="dist">
          ${dist(adopted, "d-adopt")}${dist(downgraded, "d-downgrade")}${dist(dropped, "d-drop")}${dist(held, "d-hold")}${dist(protection, "d-note")}${dist(hits === 0 ? 1 : 0, "d-none")}
        </div>
      </div>
      <div class="agents" title="规则层确定性扫描（非模型）；A=1.0 / C=0.3 / D=0；条款派只核对引文定位，反方只拿原文反驳。">
        <div class="agents-head">双实例合议 · 上下文隔离 <span class="chip-amber">${crossFamily}</span></div>
        <div class="agent-row"><span class="agent-name">条款派</span><span class="agent-model">${escape(panelClause)}</span></div>
        <div class="agent-row"><span class="agent-name opp">反方</span><span class="agent-model">${escape(panelDevil)}</span></div>
        <div class="agents-foot">
          <span class="thesis">指不回原文的票，权重为 0。</span>
        </div>
      </div>
    </div>
    <div class="flowbar">
      ${flow(1, "投料", "done")}
      ${flow(2, "选货", data.review ? "done" : "")}
      ${flow(3, "计划", data.review ? "done" : "")}
      ${flow(4, "双票", data.review ? "done" : "")}
      ${flow(5, "出票", data.review ? "done" : "")}
    </div>
  </header>

  <main class="workbench">
    <aside class="rail" id="rail">
      <details class="rail-section" id="supplySection" open>
        <summary class="rail-title" title="合同先解析，不调用模型；只接 Markdown / 文本">
          <b>01</b><span>投料口</span>
        </summary>
        <section class="rail-block upload-box" id="uploadBox">
          <div class="plan-head">
            <strong title="只接 .md / .markdown / .txt，500KB 上限；上传只解析，不调用模型。">上传合同</strong>
            <span class="plan-status" id="uploadStatus"></span>
          </div>
          <div class="upload-row">
            <input type="file" id="contractFile" accept=".md,.markdown,.txt" disabled>
            <button id="uploadContract" type="button" disabled>上传并切换</button>
          </div>
          <span class="sub" id="uploadMsg"></span>
        </section>
      </details>

      <div class="rail-title"><b>02</b><span title="v0.1 · 承包人 · 风险清单；方向只影响规则包和调用数，SKU、立场、依据源固定。">选货</span></div>
      <section class="rail-block select-box" id="selectBox">
        <div class="plan-head">
          <strong title="v0.1 · 承包人 · 风险清单。方向只影响规则包和调用数；SKU、立场、依据源在 v0.1 固定，不做假开关。">审查方向</strong>
          <span class="plan-status" id="selectStatus"></span>
        </div>
        <div class="focus-chips" id="focusChips">
          <label><input type="checkbox" value="payment" checked disabled> 付款 / 价格</label>
          <label><input type="checkbox" value="settlement" checked disabled> 结算</label>
          <label><input type="checkbox" value="schedule" checked disabled> 工期</label>
          <label><input type="checkbox" value="change" checked disabled> 变更 / 计量</label>
          <label><input type="checkbox" value="claim" checked disabled> 索赔</label>
          <label><input type="checkbox" value="warranty" checked disabled> 质保 / 保证金</label>
          <label><input type="checkbox" value="risk" checked disabled> 不可抗力 / 风险分担</label>
        </div>
      </section>

      <div class="rail-title"><b>03</b><span title="先看规则和依据，再确认消费；生成计划不调用模型。">计划</span></div>
      <section class="rail-block plan-box" id="planBox">
        <div class="plan-head">
          <strong title="生成计划只做解析、规则扫描和依据源组装，不调用模型；确认后才会调用模型。">审查计划</strong>
          <span class="plan-status" id="planStatus">尚未生成</span>
        </div>
        <div class="plan-msg" id="planMsg"></div>
        <div id="planDetail"></div>
        <div class="plan-actions">
          <button id="makePlan" type="button" disabled>生成审查计划</button>
          <button id="confirmReview" class="primary" type="button" disabled>确认并开始审查</button>
          <span class="sub" id="planHint"></span>
        </div>
      </section>

      <div class="rail-title"><b>04</b><span title="双票进度与确定性判决；这里只显示真实进度，不伪造完成状态。">核验</span></div>
      <section class="rail-block progress-box" id="progressBox">
        <div class="progress-top"><span id="progressStage">${data.review ? "审查进度 · 完成" : "审查进度"}</span><span id="progressCount">${data.review ? `${voted} / ${hits}` : "0 / 0"}</span></div>
        <div class="progress-track"><div class="progress-fill" id="progressFill" style="width:${data.review && hits ? Math.round((voted / hits) * 100) : 0}%"></div></div>
        <div class="progress-msg" id="progressMsg">${data.review ? `已完成 · ${calls ?? "?"} 次模型调用` : "用 npm run ui 打开后才能启动新的审查。"}</div>
        <ul class="progress-errors" id="progressErrors"></ul>
      </section>

      <details class="rail-fold" id="diagnostics">
        <summary title="模型自检与证据审计；模型异常会自动展开。"><span><b>05</b> 工具</span></summary>
        <div class="rail-fold-body">
          <section class="rail-block check-box" id="modelCheck">
            <div class="check-head"><strong>模型自检</strong><button id="runCheck" type="button">测试两个角色</button></div>
            <div class="check-msg" id="checkMsg">未测试。自检会各发一次模型调用，检查 JSON、证据定位和投票语义。</div>
            <div class="check-grid" id="checkGrid"></div>
          </section>
          <div class="audit-line">${evidence ? `证据包 ${evidence.findings} 条 · 缺口 ${evidence.missing} · 限制 ${evidence.limitations}` : "尚未导出证据包"}</div>
        </div>
      </details>
    </aside>

    <section class="reader">
      <div class="pane-head">
        <div>
          <div class="ph-title">合同原文</div>
        </div>
        <div class="doc-zoom" title="合同原文缩放；不改变右侧高亮偏移">
          <button id="zoomOut" type="button" aria-label="缩小合同字">−</button>
          <span id="zoomValue">100%</span>
          <button id="zoomIn" type="button" aria-label="放大合同字">＋</button>
        </div>
        <div class="legend"><span><i class="lg lg-bad"></i>不利</span><span><i class="lg lg-good"></i>有利</span><span><i class="lg lg-ev"></i>条文锚</span></div>
      </div>
      <div class="document-scroll">
        <div class="paper">
          <div class="paper-head"><span class="paper-title">合同底稿</span></div>
          <pre>${highlight(data)}</pre>
        </div>
      </div>
    </section>

    <aside class="findings" id="findings">
      <div class="pane-head">
        <div class="findings-headline"><b title="已投票 ${voted} / ${data.findings.length}；点每条右上角的“展开”查看该条引文、评分与证据链。">发现清单</b></div>
        <div class="filters">
          <button data-filter="all" class="on">全部 ${data.findings.length}</button>
          <button data-filter="adverse">不利 ${adverse}</button>
          <button data-filter="protection">有利 ${protection}</button>
          <button data-filter="adopt">采纳 ${adopted}</button>
          <button data-filter="downgrade">降级 ${downgraded}</button>
        </div>
      </div>
      <div class="findings-list">
        ${cards(data) || '<p class="empty">未命中风险规则</p>'}
      </div>
    </aside>
  </main>
</div>
<script type="application/json" id="payload">${payload}</script>
<script>
  (function(){
    var byId = {};
    var data = JSON.parse(document.getElementById("payload").textContent);
    data.findings.forEach(function(f){ byId[f.id] = f; });
    document.querySelectorAll("mark").forEach(function(m){
      var f = byId[m.getAttribute("data-f")];
      if (f) m.classList.add(f.direction === "adverse" ? "adverse" : "protection");
      m.addEventListener("click", function(){
        var card = document.querySelector('.card[data-f="' + m.getAttribute("data-f") + '"]');
        if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
    document.querySelectorAll(".card").forEach(function(card){
      card.addEventListener("click", function(e){
        if (e.target.closest("details") || e.target.closest("a") || e.target.closest("button")) return;
        var m = document.getElementById("m-" + card.getAttribute("data-f"));
        if (!m) return;
        m.scrollIntoView({ behavior: "smooth", block: "center" });
        m.classList.add("flash");
        setTimeout(function(){ m.classList.remove("flash"); }, 900);
      });
    });

    document.querySelectorAll(".card-toggle").forEach(function(btn){
      btn.addEventListener("click", function(e){
        e.stopPropagation();
        var card = btn.closest(".card");
        var open = card.classList.toggle("open");
        btn.textContent = open ? "收起 －" : "展开 ＋";
        btn.setAttribute("aria-expanded", open ? "true" : "false");
      });
    });
    document.querySelectorAll(".filters button").forEach(function(btn){
      btn.addEventListener("click", function(){
        document.querySelectorAll(".filters button").forEach(function(b){ b.classList.remove("on"); });
        btn.classList.add("on");
        var want = btn.getAttribute("data-filter");
        document.querySelectorAll(".card").forEach(function(card){
          var show = want === "all" || card.getAttribute("data-dir") === want || card.getAttribute("data-decision") === want;
          card.style.display = show ? "" : "none";
        });
      });
    });

    var paper = document.querySelector(".paper");
    var zoomValue = document.getElementById("zoomValue");
    var currentZoom = 1;
    function applyZoom(){
      if (paper) paper.style.setProperty("--doc-zoom", String(currentZoom));
      if (zoomValue) zoomValue.textContent = Math.round(currentZoom * 100) + "%";
    }
    var zoomIn = document.getElementById("zoomIn");
    var zoomOut = document.getElementById("zoomOut");
    if (zoomIn) zoomIn.addEventListener("click", function(){
      currentZoom = Math.min(2.4, Math.round((currentZoom + 0.1) * 10) / 10);
      applyZoom();
    });
    if (zoomOut) zoomOut.addEventListener("click", function(){
      currentZoom = Math.max(0.7, Math.round((currentZoom - 0.1) * 10) / 10);
      applyZoom();
    });
    applyZoom();
  })();
</script>
<script>
  (function(){
    var stageLabel = {starting:"启动", parsing:"解析合同", scanning:"扫描规则", planning:"生成计划",
      reviewing:"双票核验", judging:"加权判决", done:"完成", failed:"失败"};
    var stageEl = document.getElementById("progressStage");
    var countEl = document.getElementById("progressCount");
    var fillEl = document.getElementById("progressFill");
    var msgEl = document.getElementById("progressMsg");
    var errorsEl = document.getElementById("progressErrors");
    var planStatus = document.getElementById("planStatus");
    var planMsg = document.getElementById("planMsg");
    var planDetail = document.getElementById("planDetail");
    var makePlanBtn = document.getElementById("makePlan");
    var confirmBtn = document.getElementById("confirmReview");
    var planHint = document.getElementById("planHint");
    var fileInput = document.getElementById("contractFile");
    var uploadBtn = document.getElementById("uploadContract");
    var uploadStatus = document.getElementById("uploadStatus");
    var uploadMsg = document.getElementById("uploadMsg");
    var focusInputs = document.querySelectorAll("#focusChips input");
    var flowSteps = document.querySelectorAll(".flow-step");
    var focusLabels = {
      payment: "付款 / 价格", settlement: "结算", schedule: "工期",
      change: "变更 / 计量", claim: "索赔", warranty: "质保 / 保证金", risk: "不可抗力 / 风险分担"
    };
    var polling = false;
    var sawRunning = false;
    var currentPlan = null;
    var data = JSON.parse(document.getElementById("payload").textContent);
    var sourceById = {};
    (data.sourceIndex || []).forEach(function(s){ sourceById[s.sourceId] = s; });

    function setPlanStatus(text, cls){
      planStatus.textContent = text;
      planStatus.style.color = cls === "bad" ? "var(--red)" : (cls === "good" ? "var(--green)" : "var(--blue)");
    }

    function paintFlow(stage, status){
      var active = 0;
      if (stage === "planning") active = 2;
      else if (stage === "reviewing" || stage === "judging") active = 4;
      else if (stage === "done") active = 6;
      else if (stage === "parsing" || stage === "scanning" || stage === "starting") active = 1;
      Array.prototype.forEach.call(flowSteps, function(step, i){
        var n = i + 1;
        step.classList.remove("on", "done");
        if (status === "failed" && n === active) step.classList.add("on");
        else if (active > n || active === 6) step.classList.add("done");
        else if (active === n) step.classList.add("on");
      });
    }

    function kv(label, value){
      var d = document.createElement("div"); d.className = "plan-kv";
      var k = document.createElement("span"); k.className = "k"; k.textContent = label;
      var v = document.createElement("span"); v.className = "v"; v.textContent = value;
      d.appendChild(k); d.appendChild(v); return d;
    }

    function section(label, nodes){
      var s = document.createElement("div"); s.className = "plan-section";
      var b = document.createElement("b"); b.textContent = label; s.appendChild(b);
      nodes.forEach(function(n){ s.appendChild(n); });
      return s;
    }

    function chip(text, tier, href){
      var a = document.createElement("a");
      a.className = "plan-chip" + (tier === "demonstration" ? " demo" : "");
      a.textContent = text;
      if (href) { a.href = href; a.target = "_blank"; a.rel = "noreferrer"; }
      return a;
    }

    function selectedFocus(){
      return Array.prototype.slice.call(focusInputs).filter(function(input){ return input.checked; }).map(function(input){ return input.value; });
    }

    function applyFocus(values){
      var list = Array.isArray(values) ? values : [];
      Array.prototype.forEach.call(focusInputs, function(input){ input.checked = list.indexOf(input.value) >= 0; });
    }

    function markFocusChanged(){
      if (!currentPlan) return;
      currentPlan = null;
      confirmBtn.disabled = true;
      makePlanBtn.disabled = false;
      setPlanStatus("方向已改", "bad");
      planMsg.textContent = "审查方向已变化，当前计划不再匹配；请重新生成计划。";
      planHint.textContent = "重新生成计划后才能确认";
    }

    function renderPlan(result){
      if (!result || !result.ok || !result.plan) return false;
      currentPlan = result.plan;
      applyFocus(result.request ? result.request.focus : []);
      var consumed = result.status === "consumed";
      setPlanStatus(consumed ? "已使用" : "待确认", consumed ? "bad" : "");
      planMsg.textContent = consumed
        ? "这个计划已经启动过；请重新生成计划，不能重复启动同一份计划。"
        : "这是确定性计划：规则来自本轮扫描，依据源来自内置条文库；生成计划没有调用模型。";
      planDetail.innerHTML = "";

      var grid = document.createElement("div"); grid.className = "plan-grid";
      grid.appendChild(kv("合同", (result.contract.file || "").slice(0, 18) + " · " + String(result.contract.hash).slice(0, 8)));
      grid.appendChild(kv("条款 / 页", String(result.contract.clauses) + " / " + String(result.contract.pages)));
      grid.appendChild(kv("方向", (result.request && result.request.focus ? result.request.focus : []).map(function(v){ return focusLabels[v] || v; }).join(" / ") || "未选择"));
      grid.appendChild(kv("规则包", String(result.plan.rulePacks.length) + " 个"));
      grid.appendChild(kv("预计调用", String(result.plan.estimated.calls) + " 次 · " + (result.plan.estimated.durationSec ? "约 " + Math.ceil(result.plan.estimated.durationSec / 60) + " 分钟" : "时长未知")));
      planDetail.appendChild(grid);

      var packs = [];
      result.plan.rulePacks.forEach(function(p){
        var c = chip(p.id + ": " + p.rules.join(" / "), "demonstration", null);
        packs.push(c);
      });
      planDetail.appendChild(section("本次跑的规则包", [ (function(){ var d=document.createElement("div"); d.className="plan-chips"; packs.forEach(function(p){d.appendChild(p);}); return d; })() ]));

      var sources = [];
      (result.plan.sources || []).forEach(function(s){
        var meta = sourceById[s.sourceId] || {};
        var label = (meta.title || s.sourceId) + " · 第 " + s.articles.join(" / ") + " 条";
        sources.push(chip(label, meta.tier || "mandatory", meta.url || null));
      });
      planDetail.appendChild(section("条文依据源", [ (function(){ var d=document.createElement("div"); d.className="plan-chips"; sources.forEach(function(p){d.appendChild(p);}); return d; })() ]));

      var ex = document.createElement("ul"); ex.className = "plan-exclusions";
      (result.plan.exclusions || []).forEach(function(x){ var li=document.createElement("li"); li.textContent=x; ex.appendChild(li); });
      planDetail.appendChild(section("本次明确不做", [ex]));

      var expiry = document.createElement("div"); expiry.className = "plan-section";
      expiry.textContent = "计划有效期至 " + new Date(result.expiresAt).toLocaleTimeString("zh-CN", {hour12:false}) + "；过期或合同改动都必须重新生成。";
      planDetail.appendChild(expiry);

      makePlanBtn.disabled = false;
      makePlanBtn.textContent = "重新生成计划";
      confirmBtn.disabled = consumed;
      planHint.textContent = consumed ? "这份计划已消费，请重新生成" : "确认后才会调用 " + result.plan.estimated.calls + " 次模型";
      return true;
    }

    function setBusy(busy, hint){
      makePlanBtn.disabled = busy;
      confirmBtn.disabled = busy || !currentPlan;
      if (fileInput) fileInput.disabled = busy;
      if (uploadBtn) uploadBtn.disabled = busy;
      Array.prototype.forEach.call(focusInputs, function(input){ input.disabled = busy; });
      planHint.textContent = hint || (busy ? "正在运行，别重复启动" : "确认后才会调用模型");
    }

    function renderProgress(p){
      if (!p) return;
      stageEl.textContent = "审查进度 · " + (stageLabel[p.stage] || p.stage || "未知");
      countEl.textContent = (p.done || 0) + " / " + (p.total || 0);
      var pct = p.total > 0 ? Math.max(2, Math.round((p.done || 0) * 100 / p.total)) : (p.status === "running" ? 8 : 0);
      if (p.status === "succeeded") pct = 100;
      fillEl.style.width = pct + "%";
      fillEl.className = "progress-fill" + (p.status === "failed" ? " failed" : "");
      msgEl.textContent = p.message || "";
      errorsEl.innerHTML = "";
      (p.errors || []).slice(0, 5).forEach(function(e){
        var li = document.createElement("li"); li.textContent = e; errorsEl.appendChild(li);
      });
      paintFlow(p.stage, p.status);
      if (p.status === "running") {
        setBusy(true);
        setPlanStatus("运行中", "");
      } else if (p.status === "failed") {
        setBusy(false);
        setPlanStatus("上次失败", "bad");
        planMsg.textContent = "审查失败；当前计划已被消费，请生成新计划再试。";
        confirmBtn.disabled = true;
      }
    }

    function poll(){
      if (polling) return;
      polling = true;
      fetch("/api/progress", {cache: "no-store"}).then(function(r){ return r.json(); }).then(function(p){
        polling = false;
        renderProgress(p);
        if (p.status === "running") {
          sawRunning = true;
          setTimeout(poll, 1200);
        }
        if (p.status === "succeeded" && sawRunning) {
          setTimeout(function(){ location.reload(); }, 1800);
        }
      }).catch(function(){
        polling = false;
        makePlanBtn.disabled = true;
        confirmBtn.disabled = true;
        msgEl.textContent = "当前是静态报告；启动审查请用 npm run ui。";
      });
    }

    if (location.protocol !== "http:" && location.protocol !== "https:") {
      makePlanBtn.disabled = true;
      confirmBtn.disabled = true;
      if (fileInput) fileInput.disabled = true;
      if (uploadBtn) uploadBtn.disabled = true;
      Array.prototype.forEach.call(focusInputs, function(input){ input.disabled = true; });
      return;
    }

    makePlanBtn.disabled = false;
    if (fileInput) fileInput.disabled = false;
    if (uploadBtn) uploadBtn.disabled = false;
    Array.prototype.forEach.call(focusInputs, function(input){ input.disabled = false; });

    Array.prototype.forEach.call(focusInputs, function(input){
      input.addEventListener("change", markFocusChanged);
    });

    uploadBtn.addEventListener("click", function(){
      var file = fileInput.files && fileInput.files[0];
      if (!file) {
        uploadMsg.textContent = "先选择一个 .md / .markdown / .txt 合同文件";
        return;
      }
      if (file.size > 500000) {
        uploadMsg.textContent = "文件超过 500KB 上限";
        return;
      }
      uploadBtn.disabled = true;
      fileInput.disabled = true;
      makePlanBtn.disabled = true;
      confirmBtn.disabled = true;
      uploadStatus.textContent = "上传中";
      uploadMsg.textContent = "读取并解析 " + file.name + "；这一步不调用模型。";
      file.text().then(function(text){
        return fetch("/api/contract/upload", {
          method: "POST",
          headers: {"content-type": "application/json"},
          body: JSON.stringify({filename: file.name, text: text}),
        }).then(function(r){ return r.json(); });
      }).then(function(result){
        if (!result.ok) {
          uploadStatus.textContent = "上传失败";
          uploadMsg.textContent = (result.message || result.error || "上传失败") + (result.code ? "（" + result.code + "）" : "");
          setBusy(false);
          makePlanBtn.disabled = false;
          uploadBtn.disabled = false;
          fileInput.disabled = false;
          return;
        }
        uploadStatus.textContent = "已切换";
        uploadMsg.textContent = "已载入 " + result.contract.file + " · hash " + String(result.contract.hash).slice(0, 12) + "，正在刷新页面…";
        setTimeout(function(){ location.reload(); }, 700);
      }).catch(function(error){
        uploadStatus.textContent = "上传失败";
        uploadMsg.textContent = "上传请求失败：" + error.message;
        setBusy(false);
        makePlanBtn.disabled = false;
        uploadBtn.disabled = false;
        fileInput.disabled = false;
      });
    });

    makePlanBtn.addEventListener("click", function(){
      var focus = selectedFocus();
      if (!focus.length) {
        setPlanStatus("未选方向", "bad");
        planMsg.textContent = "至少选择一个审查方向；没有方向的计划不会启动。";
        return;
      }
      makePlanBtn.disabled = true;
      confirmBtn.disabled = true;
      setPlanStatus("生成中", "");
      planMsg.textContent = "正在解析合同、扫描规则、组装依据源；这一步不调用模型。";
      fetch("/api/review/plan", {
        method: "POST",
        headers: {"content-type": "application/json"},
        body: JSON.stringify({focus: focus}),
      }).then(function(r){ return r.json(); }).then(function(result){
        if (!result.ok) {
          makePlanBtn.disabled = false;
          setPlanStatus("生成失败", "bad");
          planMsg.textContent = (result.message || result.error || "计划生成失败") + (result.code ? "（" + result.code + "）" : "");
          return;
        }
        if (!renderPlan(result)) {
          makePlanBtn.disabled = false;
          setPlanStatus("计划无效", "bad");
          planMsg.textContent = "计划返回结构不完整";
        }
      }).catch(function(error){
        makePlanBtn.disabled = false;
        setPlanStatus("生成失败", "bad");
        planMsg.textContent = "计划请求失败：" + error.message;
      });
    });

    confirmBtn.addEventListener("click", function(){
      if (!currentPlan) return;
      if (!confirm("确认启动审查？会调用 " + currentPlan.estimated.calls + " 次模型，约 " + Math.ceil(currentPlan.estimated.durationSec / 60) + " 分钟。")) return;
      confirmBtn.disabled = true;
      makePlanBtn.disabled = true;
      setPlanStatus("启动中", "");
      planMsg.textContent = "正在校验计划有效期和合同 hash，然后启动审查进程…";
      fetch("/api/review/start", {
        method: "POST",
        headers: {"content-type": "application/json"},
        body: JSON.stringify({planId: currentPlan.planId}),
      }).then(function(r){ return r.json(); }).then(function(result){
        if (!result.ok) {
          var terminal = result.code === "PLAN_USED" || result.code === "PLAN_EXPIRED" || result.code === "PLAN_CONTRACT_MISMATCH" || result.code === "PLAN_NOT_FOUND" || result.code === "PLAN_INVALID" || result.code === "PLAN_INVALID_ID" || result.code === "SPAWN_FAILED" || result.code === "PLAN_CONSUME_FAILED";
          confirmBtn.disabled = terminal;
          makePlanBtn.disabled = false;
          setPlanStatus(terminal ? "计划已失效" : "启动失败", "bad");
          planMsg.textContent = (result.message || result.error || "启动失败") + (result.code ? "（" + result.code + "）" : "");
          return;
        }
        setPlanStatus("已启动", "good");
        planMsg.textContent = "计划已确认，审查进程已启动；进度会每 1.2 秒刷新。";
        poll();
      }).catch(function(error){
        confirmBtn.disabled = false;
        makePlanBtn.disabled = false;
        setPlanStatus("启动失败", "bad");
        planMsg.textContent = "启动请求失败：" + error.message;
      });
    });

    fetch("/api/review/plan", {cache: "no-store"}).then(function(r){ return r.json(); }).then(function(result){
      if (result.ok) {
        renderPlan(result);
        if (result.status === "pending") setPlanStatus("待确认 · 已恢复", "");
      }
    }).catch(function(){});
    poll();
  })();
</script>
<script>
  (function(){
    var btn = document.getElementById("runCheck");
    var msg = document.getElementById("checkMsg");
    var grid = document.getElementById("checkGrid");
    var checking = false;

    function retryRole(role, button, useBackup){
      if (checking) return;
      checking = true;
      button.disabled = true;
      btn.disabled = true;
      msg.textContent = (useBackup ? "正在用备用模型重试 " : "正在重试 ") + role + "，只发 1 次调用；结果会更新这张卡。";
      fetch("/api/model-check", {
        method: "POST",
        headers: {"content-type": "application/json"},
        body: JSON.stringify({role: role, backup: !!useBackup}),
      }).then(function(r){ return r.json(); }).then(function(result){
        checking = false;
        btn.disabled = false;
        renderResult(result);
      }).catch(function(error){
        checking = false;
        btn.disabled = false;
        button.disabled = false;
        msg.textContent = "重试失败：" + error.message;
      });
    }

    function card(role, backups){
      var el = document.createElement("div");
      el.className = "check-card " + (role.ok ? "ok" : "fail");
      var name = document.createElement("div");
      name.className = "name";
      name.textContent = role.label + " · " + (role.ok ? "通过" : "错误");
      var kv = document.createElement("div");
      kv.className = "kv";
      kv.textContent = role.model + " · " + role.latencyMs + "ms · 期望 " +
        (role.expectedVote > 0 ? "+1" : role.expectedVote) + " / 实际 " +
        (role.actualVote === null ? "无" : role.actualVote) + " · " + (role.grade || "无证据等级");
      el.appendChild(name);
      el.appendChild(kv);
      if (role.error) {
        var err = document.createElement("div");
        err.className = "err";
        err.textContent = "错误：" + role.error;
        el.appendChild(err);
      }
      if (role.reason) {
        var why = document.createElement("div");
        why.className = "why";
        why.textContent = "理由：" + role.reason;
        el.appendChild(why);
      }
      var retry = document.createElement("button");
      retry.className = "retry";
      retry.type = "button";
      retry.textContent = "重试此角色";
      retry.addEventListener("click", function(){ retryRole(role.role, retry, false); });
      el.appendChild(retry);
      if (backups && backups[role.role]) {
        var alt = document.createElement("button");
        alt.className = "retry";
        alt.type = "button";
        alt.textContent = "备用模型重试";
        alt.addEventListener("click", function(){ retryRole(role.role, alt, true); });
        el.appendChild(alt);
      }
      return el;
    }

    function renderResult(result){
      grid.innerHTML = "";
      if (result.error && !result.roles) {
        msg.textContent = "自检失败：" + result.error;
        var diagOnError = document.getElementById("diagnostics");
        if (diagOnError) diagOnError.open = true;
        return;
      }
      var backups = result.backups || {};
      var backupText = backups.clause || backups.devil
        ? "备用模型：" + (backups.clause || "条款派未配置") + " / " + (backups.devil || "反方未配置")
        : "备用模型未配置；在 .env 填 CLAUSE_BACKUP_MODEL / DEVIL_BACKUP_MODEL 后会出现“备用模型重试”。";
      msg.textContent = (result.ok
        ? "两个角色都通过：JSON、证据等级、投票语义没有偏离。"
        : "有角色不按约束工作，错误已显示。") + " " + backupText;
      if (result.ok === false) {
        var diag = document.getElementById("diagnostics");
        if (diag) diag.open = true;
      }
      (result.roles || []).forEach(function(role){ grid.appendChild(card(role, backups)); });
    }

    btn.addEventListener("click", function(){
      btn.disabled = true;
      msg.textContent = "正在打模型，约 1–2 分钟；失败会显示在下面的卡片里。";
      grid.innerHTML = "";
      fetch("/api/model-check", {method: "POST"}).then(function(r){ return r.json(); }).then(function(result){
        btn.disabled = false;
        renderResult(result);
      }).catch(function(error){
        btn.disabled = false;
        msg.textContent = "自检请求失败：" + error.message;
      });
    });

    if (location.protocol !== "http:" && location.protocol !== "https:") {
      btn.disabled = true;
      msg.textContent = "当前是静态报告；模型自检请用 npm run ui。";
    } else {
      fetch("/api/model-check", {cache: "no-store"}).then(function(r){ return r.json(); }).then(function(result){
        if (result.roles) { msg.textContent = "最近一次自检："; renderResult(result); }
      }).catch(function(){});
    }
  })();
</script>
</body>
</html>`;
}
