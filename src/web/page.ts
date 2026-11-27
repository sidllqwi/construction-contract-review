import type { ReportData } from "../review/data";

const escape = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 把原文按 span 切成"普通文本 + 高亮"片段；偏移直接来自解析层，不在前端重算 */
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
  downgrade: "降级 · 待人工确认",
  drop: "丢弃 · 被反方推翻",
  hold: "挂起 · 有效票不足",
};

function voteRow(label: string, v: { vote: number; grade: string; weight: number; reason: string } | undefined) {
  if (!v) return `<div class="vote"><span class="who">${label}</span><span class="grade">未产出</span></div>`;
  const num = v.vote > 0 ? "+1" : String(v.vote);
  const cls = v.vote > 0 ? "pos" : v.vote < 0 ? "neg" : "";
  return `<div class="vote"><span class="who">${label}</span><span class="num ${cls}">${num}</span><span class="grade">${v.grade} 级 · 权重 ${v.weight}</span></div>
    <div class="reason">${escape(v.reason)}</div>`;
}

const TIER_LABEL: Record<string, string> = {
  mandatory: "强制",
  demonstration: "示范",
  industry: "行业",
};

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
        : dir === "protection"
          ? `<p class="pending">反向条款：规则判定有利，不进入投票</p>`
          : `<p class="pending">尚未运行投票（npm run review）</p>`;

      return `
      <article class="card ${dir}" data-dir="${dir}" data-f="${f.id}">
        <header>
          <span class="idx">${i + 1}</span>
          <span class="rule">${escape(f.ruleId)}</span>
          <span class="pill sev-${f.severity}">${SEVERITY_LABEL[f.severity]}</span>
          <span class="pill dir-${dir}">${dir === "adverse" ? "不利" : "有利"}</span>
        </header>
        <h3>${escape(f.title)}</h3>
        <p class="claim">${escape(f.claim)}</p>
        <blockquote>${escape(f.quote)}</blockquote>
        <p class="meta">第 ${f.clauseNo} 条 · 第 ${f.page} 页 · offset ${f.startOffset}–${f.endOffset}</p>
        <p class="basis">规则基线（文字）：${escape(f.baselineRef)}</p>
        ${citationChips(f.sourceCitations)}
        <div class="votes">${votes}</div>
        ${f.revision ? revisionBlock(f.revision) : ""}
      </article>`;
    })
    .join("");
}

export function renderPage(data: ReportData): string {
  const adverse = data.findings.filter((f) => f.direction === "adverse").length;
  const protection = data.findings.length - adverse;
  const decided = data.findings.filter((f) => f.review);
  const adopted = decided.filter((f) => f.review!.decision === "adopt").length;
  const downgraded = decided.filter((f) => f.review!.decision === "downgrade").length;
  const dropped = decided.filter((f) => f.review!.decision === "drop").length;
  const held = decided.filter((f) => f.review!.decision === "hold").length;
  const revisionCount = data.findings.filter((f) => f.revision).length;
  const payload = JSON.stringify(data).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>合同审查 · ${escape(data.file)}</title>
<style>
  :root{
    --paper:#f7f5f0; --ink:#1c1b19; --muted:#6b6862; --line:#ddd8ce;
    --adverse:#b42318; --protection:#067647; --accent:#1f4e79;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--paper);color:var(--ink);
    font:15px/1.75 "Songti SC","Noto Serif SC",Georgia,serif}
  header.top{position:sticky;top:0;z-index:10;background:rgba(247,245,240,.94);
    backdrop-filter:blur(6px);border-bottom:1px solid var(--line);padding:14px 28px}
  .title{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
  .title h1{font-size:17px;margin:0;letter-spacing:.04em}
  .title .sub{color:var(--muted);font-size:12px;font-family:ui-monospace,monospace}
  .stats{display:flex;gap:18px;margin-top:6px;font-size:12.5px;color:var(--muted)}
  .stats b{font-family:ui-monospace,monospace;color:var(--ink)}
  .stats .bad b{color:var(--adverse)} .stats .good b{color:var(--protection)}
  main{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(360px,.85fr);gap:0}
  .doc{padding:28px 32px 80px;border-right:1px solid var(--line)}
  .doc pre{white-space:pre-wrap;word-break:break-word;margin:0;font:inherit;font-size:14.5px}
  mark{background:transparent;border-bottom:2px solid var(--accent);padding:1px 0;cursor:pointer}
  mark.adverse{border-color:var(--adverse);background:rgba(180,35,24,.07)}
  mark.protection{border-color:var(--protection);background:rgba(6,118,71,.07)}
  mark.flash{background:#ffe58f;transition:background .2s}
  .page-mark{display:inline-block;margin:10px 0;padding:0 8px;border-radius:3px;
    background:#e9e5da;color:var(--muted);font-size:12px;letter-spacing:.08em}
  .panel{padding:18px 22px 80px;max-height:calc(100vh - 90px);overflow:auto}
  .panel h2{font-size:13px;letter-spacing:.12em;color:var(--muted);margin:0 0 12px;font-weight:400}
  .filters{display:flex;gap:8px;margin-bottom:16px}
  .filters button{font:inherit;font-size:12.5px;padding:3px 10px;border:1px solid var(--line);
    background:#fff;color:var(--muted);border-radius:999px;cursor:pointer}
  .filters button.on{background:var(--ink);color:#fff;border-color:var(--ink)}
  .card{border:1px solid var(--line);background:#fffdf8;border-radius:6px;padding:13px 15px;margin-bottom:12px;
    cursor:pointer;transition:box-shadow .15s,transform .15s}
  .card:hover{box-shadow:0 3px 14px rgba(0,0,0,.07);transform:translateY(-1px)}
  .card header{display:flex;align-items:center;gap:8px;font-family:ui-monospace,monospace;font-size:11.5px}
  .card .idx{color:var(--muted)}
  .card .rule{color:var(--accent);letter-spacing:.06em}
  .pill{font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
  .pill.dir-adverse{color:var(--adverse);border-color:rgba(180,35,24,.35);background:rgba(180,35,24,.06)}
  .pill.dir-protection{color:var(--protection);border-color:rgba(6,118,71,.35);background:rgba(6,118,71,.06)}
  .pill.sev-critical{color:#7a271a;background:#fbe4e0;border-color:#f3c6bd}
  .card h3{font-size:14px;margin:8px 0 6px;font-weight:600;letter-spacing:.02em}
  .claim{margin:0 0 8px;font-size:13px;color:#3a3833}
  blockquote{margin:0 0 8px;padding:6px 10px;border-left:3px solid var(--line);
    background:#f5f2ea;font-size:12.5px;color:#4a4741;font-family:ui-monospace,monospace}
  .meta{margin:0 0 4px;font-size:11px;color:var(--muted);font-family:ui-monospace,monospace}
  .basis{margin:0;font-size:11.5px;color:var(--muted)}
  .citations{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 0;align-items:center}
  .cite-label{font-size:10px;color:var(--muted);letter-spacing:.04em}
  .cite{display:inline-block;padding:2px 7px;border:1px solid #c9d8c9;border-radius:999px;
    background:#eef5ee;color:#1d5b3a;font-size:10.5px;text-decoration:none;line-height:1.6}
  .cite:hover{background:#dcecdc}
  .cite.tier-demonstration{border-color:#cfd9e8;background:#f0f4fa;color:#274b78}
  .cite.tier-industry{border-color:#e3d8c5;background:#faf6ed;color:#6b4e1f}
  .cite-note{font-size:10px;color:#6b6862;line-height:1.5;flex-basis:100%}
  .no-source{margin:6px 0 0;font-size:10.5px;color:#8a6100}
  .decision-reason{margin-top:3px;font-size:10.5px;color:#6b6862;line-height:1.5}
  .errors{margin:5px 0 0 14px;padding:0;color:#b42318;font-size:10.5px;line-height:1.55}
  .errors li{margin:0}
  .progress-box{margin-top:10px;padding:10px 12px;border:1px solid var(--line);background:#fffdf7}
  .progress-top{display:flex;justify-content:space-between;font-size:11px;color:var(--muted);font-family:ui-monospace,monospace}
  .progress-track{height:6px;background:#e9e4da;border-radius:999px;margin:7px 0;overflow:hidden}
  .progress-fill{height:100%;width:0;background:var(--accent);transition:width .3s ease}
  .progress-fill.failed{background:var(--adverse)}
  .progress-msg{font-size:11px;color:var(--muted);line-height:1.5}
  .progress-errors{margin:4px 0 0 14px;padding:0;color:var(--adverse);font-size:10.5px}
  .progress-actions{display:flex;gap:8px;align-items:center;margin-top:7px}
  .progress-actions button{border:1px solid #b9c9d8;background:#eef4f9;color:#1f4e79;border-radius:4px;
    padding:4px 10px;font-size:11px;cursor:pointer}
  .progress-actions button:disabled{opacity:.5;cursor:not-allowed}
  .plan-box{margin-top:10px;padding:10px 12px;border:1px solid #c9d8e6;background:#f5f8fc}
  .plan-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
  .plan-head strong{font-size:11.5px}
  .plan-status{font-size:10.5px;color:#1f4e79;font-family:ui-monospace,monospace}
  .plan-msg{margin-top:6px;font-size:10.5px;color:var(--muted);line-height:1.5}
  .plan-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:7px}
  .plan-kv{padding:6px 7px;border:1px solid var(--line);background:#fff;font-size:10px;line-height:1.5}
  .plan-kv .k{color:var(--muted);display:block}
  .plan-kv .v{font-family:ui-monospace,monospace;color:var(--ink);word-break:break-word}
  .plan-section{margin-top:7px;font-size:10.5px;color:#3a3833;line-height:1.5}
  .plan-section b{font-size:10px;color:var(--muted);font-weight:400;display:block;margin-bottom:2px}
  .plan-chips{display:flex;flex-wrap:wrap;gap:4px}
  .plan-chip{display:inline-block;padding:1px 6px;border:1px solid #c9d8c9;border-radius:999px;
    background:#eef5ee;color:#1d5b3a;font-size:10px;text-decoration:none}
  .plan-chip.demo{border-color:#cfd9e8;background:#f0f4fa;color:#274b78}
  .plan-exclusions{margin:2px 0 0 12px;padding:0}
  .plan-exclusions li{margin:0}
  .plan-actions{display:flex;gap:8px;align-items:center;margin-top:9px;flex-wrap:wrap}
  .plan-actions button{border:1px solid #b9c9d8;background:#eef4f9;color:#1f4e79;border-radius:4px;
    padding:4px 10px;font-size:11px;cursor:pointer}
  .plan-actions button.primary{border-color:#1f4e79;background:#1f4e79;color:#fff}
  .plan-actions button:disabled{opacity:.5;cursor:not-allowed}
  .plan-actions .sub{font-size:10px;color:var(--muted)}
  .upload-box{margin-top:10px;padding:10px 12px;border:1px solid #d8d2c4;background:#fbfaf6}
  .upload-row{display:flex;gap:8px;align-items:center;margin-top:7px;flex-wrap:wrap}
  .upload-row input[type=file]{font-size:10.5px;color:var(--muted);max-width:260px}
  .upload-row button{border:1px solid #d7c9a6;background:#faf5e8;color:#6b4e1f;border-radius:4px;
    padding:4px 10px;font-size:11px;cursor:pointer}
  .upload-row button:disabled,.upload-row input:disabled{opacity:.5;cursor:not-allowed}
  .upload-row .sub{font-size:10px;color:var(--muted)}
  .select-box{margin-top:10px;padding:10px 12px;border:1px solid #d8d2c4;background:#fffdf7}
  .focus-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
  .focus-chips label{display:inline-flex;align-items:center;gap:4px;border:1px solid #e2d8c2;
    background:#fbf7ec;border-radius:14px;padding:3px 8px;font-size:10.5px;color:#5e4c2c;cursor:pointer}
  .focus-chips label:has(input:checked){border-color:#9c7a38;background:#f4e9cd;color:#4d3614}
  .focus-chips input{accent-color:#9c7a38;margin:0}
  .focus-chips label:has(input:disabled){opacity:.55;cursor:not-allowed}
  .check-box{margin-top:10px;padding:10px 12px;border:1px solid var(--line);background:#fbfaf6}
  .check-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
  .check-head strong{font-size:11.5px}
  .check-head button{border:1px solid #d7c9a6;background:#faf5e8;color:#6b4e1f;border-radius:4px;
    padding:4px 10px;font-size:11px;cursor:pointer}
  .check-head button:disabled{opacity:.5;cursor:not-allowed}
  .check-msg{margin-top:6px;font-size:10.5px;color:var(--muted)}
  .check-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:7px}
  .check-card{padding:7px 8px;border:1px solid var(--line);background:#fff;font-size:10.5px;line-height:1.5}
  .check-card.ok{border-color:#b9d8c6;background:#f4faf5}
  .check-card.fail{border-color:#e3b7b3;background:#fdf5f4}
  .check-card .name{font-weight:700;margin-bottom:3px}
  .check-card .kv{color:var(--muted);font-family:ui-monospace,monospace}
  .check-card .err{color:var(--adverse);margin-top:3px}
  .check-card .why{color:#55524c;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .check-card .retry{margin-top:5px;border:1px solid #d7c9a6;background:#faf5e8;color:#6b4e1f;
    border-radius:3px;padding:2px 7px;font-size:10px;cursor:pointer}
  .check-card .retry:disabled{opacity:.5;cursor:not-allowed}
  .votes{margin-top:10px;border-top:1px dashed var(--line);padding-top:8px;font-size:11.5px}
  .vote{display:flex;gap:6px;align-items:baseline;margin-bottom:2px;font-family:ui-monospace,monospace}
  .vote .who{color:var(--muted);min-width:44px}
  .vote .num{font-weight:700}
  .vote .num.pos{color:var(--protection)} .vote .num.neg{color:var(--adverse)}
  .vote .grade{color:var(--muted)}
  .reason{color:#55524c;font-size:11px;line-height:1.55;margin:2px 0 6px 50px;
    display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .decision{margin-top:6px;font-size:12px;font-family:ui-monospace,monospace}
  .decision.adopt{color:var(--protection)} .decision.drop{color:var(--adverse)}
  .decision.hold,.decision.downgrade{color:#8a6100}
  .revision{margin-top:9px;padding:8px 10px;border:1px solid #e6d8b8;background:#fcf8ec}
  .rev-head{display:flex;justify-content:space-between;gap:8px;align-items:baseline;font-size:10.5px;
    color:#6b4e1f;letter-spacing:.06em}
  .rev-head em{font-style:normal;font-size:9.5px;color:#8d8067}
  .revision ol{margin:6px 0 5px 16px;padding:0;font-size:11px;line-height:1.6;color:#3f3a31}
  .revision li{margin:2px 0}
  .rev-side{margin:4px 0 2px;font-size:10px;line-height:1.55;color:#6b6254}
  .rev-meta{margin:2px 0 0;font-size:9px;color:#8d8067;text-align:right}
  .pending{margin-top:8px;font-size:11px;color:var(--muted);font-style:italic}
  .empty{padding:60vh 0;text-align:center;color:var(--muted)}
  @media (max-width:980px){ main{grid-template-columns:1fr} .doc{border-right:0;border-bottom:1px solid var(--line)} }
</style>
</head>
<body>
<header class="top">
  <div class="title">
    <h1>合同审查 · 证据核验</h1>
    <span class="sub">${escape(data.file)} · sha256 ${data.hash.slice(0, 12)}</span>
  </div>
  <div class="stats">
    <span>条款 <b>${data.clauses.length}</b></span>
    <span>命中 <b>${data.findings.length}</b></span>
    <span class="bad">不利 <b>${adverse}</b></span>
    <span class="good">有利 <b>${protection}</b></span>
    ${
      data.review
        ? `<span>已投票 <b>${decided.length}</b></span>
           <span class="good">采纳 <b>${adopted}</b></span>
           <span>降级 <b>${downgraded}</b></span>
           <span class="bad">丢弃 <b>${dropped}</b></span>
           <span>挂起 <b>${held}</b></span>
           ${revisionCount ? `<span>修改方向 <b>${revisionCount}</b></span>` : ""}`
        : ""
    }
  </div>
  ${
    data.review
      ? `<div class="stats"><span class="sub">面板：条款派 ${escape(
          data.review.panel.clause.model,
        )} / 反方 ${escape(data.review.panel.devil.model)} · 跨家族 ${
          data.review.panel.crossFamily ? "是" : "否（同族双实例：独立性只来自上下文与提示词隔离）"
        } · 判决时间 ${escape(data.review.generatedAt)}${
          data.review.runId ? ` · ${escape(data.review.runId)}` : ""
        }</span></div>`
      : `<div class="stats"><span class="sub">尚未运行投票：npm run review（判决结果会按内容 hash 自动挂到本页）。</span></div>`
  }
  ${
    data.review?.evidencePack
      ? `<div class="stats"><span class="sub">证据包：<a href="${escape(
          data.review.evidencePack.path,
        )}" download>下载 JSON</a> · ${data.review.evidencePack.findings} 条结论${
          data.review.evidencePack.missing ? ` · ${data.review.evidencePack.missing} 个缺口` : ""
        }${data.review.evidencePack.limitations ? ` · ${data.review.evidencePack.limitations} 条旧格式限制` : ""}（合同锚 + 条文锚 + 票）</span></div>`
      : ""
  }
  <div class="stats"><span class="sub">点击任一条结论，原文中的下划线会闪一下；下划线颜色 = 方向。</span></div>
  <div class="upload-box" id="uploadBox">
    <div class="plan-head">
      <strong>投料口</strong>
      <span class="plan-status" id="uploadStatus">当前合同已加载</span>
    </div>
    <div class="upload-row">
      <input type="file" id="contractFile" accept=".md,.markdown,.txt" disabled>
      <button id="uploadContract" type="button" disabled>上传并切换</button>
      <span class="sub" id="uploadMsg">当前：${escape(data.file)} · hash ${data.hash.slice(0, 12)} · 只接受含条款编号的 Markdown/文本</span>
    </div>
  </div>
  <div class="select-box" id="selectBox">
    <div class="plan-head">
      <strong>选货</strong>
      <span class="plan-status" id="selectStatus">v0.1 · 承包人 · 风险清单（固定）</span>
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
    <span class="sub">方向只影响规则包和模型调用数；SKU、立场、依据源在 v0.1 固定，不做假开关。所选方向没有命中风险规则时，不会生成计划。</span>
  </div>
  <div class="plan-box" id="planBox">
    <div class="plan-head">
      <strong>审查计划</strong>
      <span class="plan-status" id="planStatus">尚未生成</span>
    </div>
    <div class="plan-msg" id="planMsg">先生成计划，确认规则包、依据源和预计调用次数；生成计划本身不调用模型。</div>
    <div id="planDetail"></div>
    <div class="plan-actions">
      <button id="makePlan" type="button" disabled>生成审查计划</button>
      <button id="confirmReview" class="primary" type="button" disabled>确认并开始审查</button>
      <span class="sub" id="planHint">确认后才会调用模型</span>
    </div>
  </div>
  <div class="progress-box" id="progressBox">
    <div class="progress-top">
      <span id="progressStage">审查进度</span>
      <span id="progressCount">0 / 0</span>
    </div>
    <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
    <div class="progress-msg" id="progressMsg">用 npm run ui 打开后才能启动新的审查；当前页面显示的是已落盘结果。</div>
    <ul class="progress-errors" id="progressErrors"></ul>
  </div>
  <div class="check-box" id="modelCheck">
    <div class="check-head">
      <strong>模型自检</strong>
      <button id="runCheck" type="button">测试两个角色</button>
    </div>
    <div class="check-msg" id="checkMsg">未测试。自检会各发一次模型调用，检查 JSON、证据定位和投票语义。</div>
    <div class="check-grid" id="checkGrid"></div>
  </div>
</header>
<main>
  <section class="doc"><pre>${highlight(data)}</pre></section>
  <aside class="panel">
    <h2>发现清单</h2>
    <div class="filters">
      <button data-filter="all" class="on">全部 ${data.findings.length}</button>
      <button data-filter="adverse">不利 ${adverse}</button>
      <button data-filter="protection">有利 ${protection}</button>
    </div>
    ${cards(data) || '<p class="empty">未命中</p>'}
  </aside>
</main>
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
      card.addEventListener("click", function(){
        var m = document.getElementById("m-" + card.getAttribute("data-f"));
        if (!m) return;
        m.scrollIntoView({ behavior: "smooth", block: "center" });
        m.classList.add("flash");
        setTimeout(function(){ m.classList.remove("flash"); }, 900);
      });
    });
    document.querySelectorAll(".filters button").forEach(function(btn){
      btn.addEventListener("click", function(){
        document.querySelectorAll(".filters button").forEach(function(b){ b.classList.remove("on"); });
        btn.classList.add("on");
        var want = btn.getAttribute("data-filter");
        document.querySelectorAll(".card").forEach(function(card){
          card.style.display = (want === "all" || card.getAttribute("data-dir") === want) ? "" : "none";
        });
      });
    });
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
    var selectStatus = document.getElementById("selectStatus");
    var focusLabels = {
      payment: "付款 / 价格", settlement: "结算", schedule: "工期",
      change: "变更 / 计量", claim: "索赔", warranty: "质保 / 保证金", risk: "不可抗力 / 风险分担"
    };
    var polling = false;
    var currentPlan = null;
    var data = JSON.parse(document.getElementById("payload").textContent);
    var sourceById = {};
    (data.sourceIndex || []).forEach(function(s){ sourceById[s.sourceId] = s; });

    function setPlanStatus(text, cls){
      planStatus.textContent = text;
      planStatus.style.color = cls === "bad" ? "var(--adverse)" : (cls === "good" ? "var(--protection)" : "#1f4e79");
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
      planMsg.textContent = "审查方向已变化，当前已生成的计划不再匹配；请重新生成计划。";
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
        if (p.status === "running") setTimeout(poll, 1200);
        if (p.status === "succeeded") setTimeout(function(){ location.reload(); }, 1800);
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
      if (selectStatus) selectStatus.textContent = "静态报告";
      uploadStatus.textContent = "静态报告";
      planMsg.textContent = "当前是静态报告；生成计划和启动审查请用 npm run ui。";
      return;
    }

    makePlanBtn.disabled = false;
    if (fileInput) fileInput.disabled = false;
    if (uploadBtn) uploadBtn.disabled = false;
    Array.prototype.forEach.call(focusInputs, function(input){ input.disabled = false; });
    if (selectStatus) selectStatus.textContent = "v0.1 · 承包人 · 风险清单（固定）";
    uploadStatus.textContent = "当前合同已加载";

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
        return;
      }
      var backups = result.backups || {};
      var backupText = backups.clause || backups.devil
        ? "备用模型：" + (backups.clause || "条款派未配置") + " / " + (backups.devil || "反方未配置")
        : "备用模型未配置；在 .env 填 CLAUSE_BACKUP_MODEL / DEVIL_BACKUP_MODEL 后会出现“备用模型重试”。";
      msg.textContent = (result.ok
        ? "两个角色都通过：JSON、证据等级、投票语义没有偏离。"
        : "有角色不按约束工作，错误已显示。") + " " + backupText;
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
