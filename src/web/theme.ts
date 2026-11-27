/* 视觉层：暖白图纸底 + 朱红/墨绿/制图蓝；信息密度高，但不做假数据。 */
export const THEME_CSS = `
:root{
  --board:#ded4bd; --board2:#ebe2ce; --paper:#fffbf2; --paper2:#f7f0df;
  --pane:#efe7d3; --card:#fffdf6;
  --ink:#211e17; --ink2:#5f5645; --ink3:#8c7f68;
  --line:#d7c9ae; --line2:#b6a789;
  --red:#a93324; --red-bg:rgba(169,51,36,.10); --red-bg2:rgba(169,51,36,.18);
  --green:#1e6b4f; --green-bg:rgba(30,107,79,.09); --green-bg2:rgba(30,107,79,.17);
  --amber:#8c6108; --amber-br:#b8810e; --amber-bg:rgba(184,129,14,.12);
  --blue:#244f87; --blue-bg:rgba(36,79,135,.08);
  --gray:#6d6455; --gray-bg:rgba(109,100,85,.10);
  --hard:3px 3px 0 rgba(33,30,23,.10);
  --sans:'PingFang SC','Hiragino Sans GB','Microsoft YaHei','WenQuanYi Micro Hei',system-ui,-apple-system,'Segoe UI',sans-serif;
  --serif:'Songti SC','STSong','Noto Serif CJK SC','SimSun','NSimSun',serif;
  --mono:ui-monospace,'SF Mono','Cascadia Mono',Consolas,'Courier New',monospace;
}
*{box-sizing:border-box}
html,body{height:100%}
body{
  margin:0;color:var(--ink);background-color:var(--board);
  background-image:linear-gradient(rgba(90,75,45,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(90,75,45,.05) 1px,transparent 1px);
  background-size:28px 28px;font:13px/1.6 var(--sans);overflow:hidden;
}
body::after{
  content:'';position:fixed;inset:0;z-index:9999;pointer-events:none;opacity:.025;mix-blend-mode:multiply;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E");
}
::selection{background:var(--red-bg2)}
button{font:inherit;cursor:pointer;color:inherit}
a{color:var(--blue)}
:focus-visible{outline:2px solid var(--blue);outline-offset:1px}
*{scrollbar-width:thin;scrollbar-color:#c9bc9f #ece5d4}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-track{background:#ece5d4;border-left:1px solid var(--line)}
::-webkit-scrollbar-thumb{background:#c9bc9f;border:2px solid #ece5d4}
::-webkit-scrollbar-thumb:hover{background:#a89a7c}

.app{height:100vh;max-width:1900px;margin:0 auto;display:flex;flex-direction:column}

/* ===== 图纸标题栏 ===== */
.topbar{flex:none;position:relative;z-index:40;background:linear-gradient(180deg,var(--paper2),#f3ebd9);border-bottom:3px double var(--ink);padding:0 20px 11px}
.brand-row{display:flex;align-items:center;gap:12px;padding:12px 0 9px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.seal{width:35px;height:35px;flex:none;background:var(--red);color:#fff8ec;font:700 20px/1 var(--serif);display:grid;place-items:center;box-shadow:var(--hard);border:1px solid #7d2419}
.brand{flex:1 1 420px;min-width:250px}
.brand-title{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.brand-title h1{margin:0;font-size:20px;letter-spacing:.06em}
.brand-sub{font-size:11px;color:var(--ink2);letter-spacing:.06em}
.brand-desc{margin-top:2px;font-size:10.5px;color:var(--ink3)}
.top-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-left:auto}
.mode-chip{font:10px var(--mono);letter-spacing:.06em;border:1px dashed var(--line2);padding:3px 8px;background:var(--paper);color:var(--ink2)}
.action-link{font-size:11px;text-decoration:none;border:1px solid var(--line2);background:var(--paper);padding:4px 9px;color:var(--blue);box-shadow:2px 2px 0 rgba(33,30,23,.06)}
.action-link:hover{background:var(--blue);border-color:var(--blue);color:var(--paper2)}
.action-link.alert{border-color:var(--amber-br);color:var(--amber);background:var(--amber-bg)}

.contract-row{display:flex;align-items:center;gap:9px;padding:8px 0 7px;flex-wrap:wrap;border-bottom:1px solid var(--line)}
.contract-name{font:700 15px var(--serif);letter-spacing:.03em}
.hashchip{display:inline-flex;align-items:center;gap:5px;font:10px var(--mono);border:1px solid var(--line2);background:var(--paper);padding:3px 7px;color:var(--blue)}
.hashchip b{font-weight:700;letter-spacing:.05em}
.docmeta{font:10px var(--mono);color:var(--ink3);margin-left:auto;letter-spacing:.03em}
.runmeta{font:10px var(--mono);color:var(--ink3);border-left:1px solid var(--line);padding-left:9px}

.dash{display:grid;grid-template-columns:minmax(0,1.32fr) minmax(360px,.9fr);gap:12px;margin-top:10px}
.stats{display:flex;position:relative;border:1px solid var(--line2);background:var(--paper);padding:7px 2px 12px;box-shadow:2px 2px 0 rgba(33,30,23,.05)}
.stat{flex:1;min-width:60px;text-align:center;padding:0 5px;border-left:1px solid var(--line)}
.stat:first-child{border-left:0}
.stat .n{display:block;font:700 22px/1.1 var(--mono);font-variant-numeric:tabular-nums}
.stat .l{display:block;margin-top:2px;font-size:10.5px;font-weight:700}
.stat .s{display:none;margin-top:1px;font-size:9px;color:var(--ink3);white-space:nowrap}
.stat-extra{flex:0 0 auto;align-self:center;border-left:1px solid var(--line);padding:0 10px;font:9px var(--mono);color:var(--ink3);white-space:nowrap}
.n.red{color:var(--red)}.n.green{color:var(--green)}.n.amber{color:var(--amber)}.n.gray{color:var(--gray)}.n.ink{color:var(--ink)}
.dist{position:absolute;left:0;right:0;bottom:0;height:4px;display:flex;background:var(--gray-bg)}
.dist i{height:100%;transition:width .6s ease}
.d-adopt{background:var(--red)}.d-downgrade{background:var(--amber-br)}.d-drop{background:#a89a7c}.d-hold{background:#d29b28}.d-note{background:var(--green)}.d-none{background:var(--line2)}

.agents{display:flex;flex-direction:column;gap:4px;border:1px solid var(--line2);background:var(--paper);padding:8px 12px 7px;box-shadow:2px 2px 0 rgba(33,30,23,.05)}
.agents-head{display:flex;align-items:center;gap:7px;font-size:10.5px;font-weight:700;letter-spacing:.05em;color:var(--ink2);flex-wrap:wrap}
.chip-amber{font:10px var(--mono);color:var(--amber);background:var(--amber-bg);border:1px solid var(--amber-br);padding:1px 6px}
.agent-row{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;font-size:11px}
.agent-name{font-weight:700;border:1px solid var(--ink);background:var(--paper2);padding:0 5px;font-size:10.5px}
.agent-name.opp{border-color:var(--blue);color:var(--blue)}
.agent-model{font:10px var(--mono);background:var(--gray-bg);padding:0 5px;color:var(--ink)}
.agent-duty{font-size:10.5px;color:var(--ink2)}
.agents-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-top:1px dashed var(--line);padding-top:5px;margin-top:2px}
.rulechip{font-size:9.5px;color:var(--ink2);border:1px dashed var(--line2);padding:1px 5px}
.weights{font:9.5px var(--mono);color:var(--ink3)}
.thesis{font:700 12px var(--serif);color:var(--red);margin-left:auto;white-space:nowrap}
.thesis::before{content:'';display:inline-block;width:6px;height:6px;background:var(--red);margin-right:5px;vertical-align:1px}

.flowbar{display:flex;align-items:center;gap:0;margin-top:10px;border:1px solid var(--line);background:var(--paper);overflow:hidden}
.flow-step{flex:1;position:relative;display:flex;align-items:center;justify-content:center;gap:6px;padding:6px 4px;font-size:10.5px;color:var(--ink3);border-right:1px solid var(--line)}
.flow-step:last-child{border-right:0}
.flow-step b{font:700 9px var(--mono);color:var(--ink3)}
.flow-step.on{background:var(--ink);color:var(--paper2)}
.flow-step.on b{color:#e5cda6}
.flow-step.done{color:var(--green);background:var(--green-bg)}
.flow-step.done b{color:var(--green)}

/* ===== 工作台三栏 ===== */
.workbench{flex:1;min-height:0;display:grid;grid-template-columns:320px minmax(0,1fr) minmax(470px,.9fr)}
.rail{min-height:0;overflow-y:auto;background:var(--paper2);border-right:1px solid var(--line2);padding:12px 12px 60px}
.rail-title{display:flex;align-items:baseline;gap:7px;margin:1px 0 8px;font:700 10px var(--mono);letter-spacing:.16em;color:var(--ink2)}
.rail-title b{color:var(--red);font-size:14px}
.rail-fold{margin:2px 0 10px;border-top:1px dashed var(--line2);padding-top:8px}
.rail-fold summary{display:flex;align-items:baseline;gap:7px;cursor:pointer;font:700 10px var(--mono);letter-spacing:.16em;color:var(--ink2);list-style:none}
.rail-fold summary::-webkit-details-marker{display:none}
.rail-fold summary b{color:var(--red);font-size:14px;font-weight:700}
.rail-fold summary small{font:9px var(--mono);color:var(--ink3);letter-spacing:0;margin-left:auto}
.rail-fold summary::before{content:'▸';color:var(--blue);font-size:14px}
.rail-fold[open] summary::before{content:'▾'}
.rail-fold-body{padding-top:8px}
.rail-section{margin:0}
.rail-section summary{list-style:none;cursor:pointer}
.rail-section summary::-webkit-details-marker{display:none}
.rail-section summary::before{content:'▾';color:var(--blue);font-size:14px;margin-right:-2px}
.rail-section:not([open]) summary::before{content:'▸'}
.audit-line{margin-top:6px;font:9px var(--mono);line-height:1.6;color:var(--ink3)}
.rail-block{border:1px solid var(--line2);background:var(--paper);padding:10px 11px;margin-bottom:10px;box-shadow:2px 2px 0 rgba(33,30,23,.05);scroll-margin:10px}
.rail-block .plan-head{display:flex;align-items:center;justify-content:space-between;gap:7px;flex-wrap:wrap}
.rail-block .plan-head strong{font-size:11px;letter-spacing:.04em}
.rail-block .plan-status{font:9.5px var(--mono);color:var(--blue)}
.rail-block .sub{display:block;margin-top:5px;font-size:9.5px;line-height:1.55;color:var(--ink3)}
.rail-block .plan-msg{margin-top:5px;font-size:10px;line-height:1.55;color:var(--ink2)}
.upload-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px}
.upload-row input[type=file]{max-width:100%;font-size:9.5px;color:var(--ink2)}
.upload-row button,.plan-actions button,.check-head button{border:1px solid var(--line2);background:var(--paper2);padding:4px 8px;font-size:10px;box-shadow:1px 1px 0 rgba(33,30,23,.06)}
.upload-row button:hover,.plan-actions button:hover,.check-head button:hover{background:var(--ink);color:var(--paper);border-color:var(--ink)}
button:disabled{opacity:.45;cursor:not-allowed;box-shadow:none}
.plan-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:7px}
.plan-actions button.primary{border-color:var(--ink);background:var(--ink);color:var(--paper);font-weight:700}
.plan-actions button.primary:hover{background:var(--red);border-color:var(--red)}
.plan-actions .sub{margin:0;flex-basis:100%;font-size:9px}
.plan-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:6px}
.plan-kv{border:1px solid var(--line);background:var(--paper2);padding:4px 6px;font-size:9px;line-height:1.5}
.plan-kv .k{display:block;color:var(--ink3)}
.plan-kv .v{display:block;color:var(--ink);font-family:var(--mono);word-break:break-word}
.plan-section{margin-top:6px;font-size:9.5px;line-height:1.55;color:var(--ink2)}
.plan-section b{display:block;margin-bottom:2px;font-size:9px;font-weight:400;color:var(--ink3)}
.plan-chips{display:flex;flex-wrap:wrap;gap:3px}
.plan-chip{display:inline-block;padding:1px 5px;border:1px solid #c9d8c9;background:#eef5ee;color:#1d5b3a;font-size:9px;text-decoration:none;line-height:1.55}
.plan-chip.demo{border-color:#cfd9e8;background:#f0f4fa;color:#274b78}
.plan-exclusions{margin:2px 0 0 12px;padding:0}
.plan-exclusions li{margin:0}
.focus-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.focus-chips label{display:inline-flex;align-items:center;gap:3px;border:1px solid #dfd3bd;background:#fbf7ec;padding:2px 6px;font-size:9.5px;color:#5e4c2c;cursor:pointer}
.focus-chips label:has(input:checked){border-color:#9c7a38;background:#f4e9cd;color:#4d3614}
.focus-chips input{accent-color:#9c7a38;margin:0;width:11px;height:11px}
.focus-chips label:has(input:disabled){opacity:.55;cursor:not-allowed}
.progress-box .progress-top{display:flex;justify-content:space-between;gap:6px;font:9.5px var(--mono);color:var(--ink2);flex-wrap:wrap}
.progress-track{height:8px;background:#e7decb;border:1px solid var(--line);margin:6px 0;overflow:hidden}
.progress-fill{height:100%;width:0;background:var(--blue);transition:width .3s ease}
.progress-fill.failed{background:var(--red)}
.progress-msg{font-size:9.5px;color:var(--ink2);line-height:1.55}
.progress-errors{margin:4px 0 0 14px;padding:0;color:var(--red);font-size:9px}
.check-head{display:flex;justify-content:space-between;align-items:center;gap:6px}
.check-msg{margin-top:5px;font-size:9.5px;color:var(--ink3);line-height:1.55}
.check-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:6px}
.check-card{border:1px solid var(--line);background:var(--paper2);padding:5px 6px;font-size:9px;line-height:1.5}
.check-card.ok{border-color:#b9d8c6;background:#f4faf5}
.check-card.fail{border-color:#e3b7b3;background:#fdf5f4}
.check-card .name{font-weight:700;margin-bottom:2px}
.check-card .kv{color:var(--ink3);font-family:var(--mono);font-size:8px}
.check-card .err{color:var(--red);margin-top:2px}
.check-card .why{margin-top:2px;color:var(--ink2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.check-card .retry{margin-top:4px;border:1px solid var(--line2);background:var(--paper);padding:1px 5px;font-size:8px}

/* ===== 合同底稿 ===== */
.reader{min-height:0;display:flex;flex-direction:column;overflow:hidden;background:var(--board2)}
.pane-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap;border-bottom:1px solid var(--line2);padding:9px 14px 8px;background:rgba(247,240,223,.94);position:sticky;top:0;z-index:15;backdrop-filter:blur(5px)}
.ph-title{font-size:12px;font-weight:700;letter-spacing:.08em}
.ph-eyebrow{font:9px var(--mono);letter-spacing:.12em;color:var(--ink3)}
.doc-zoom{display:flex;align-items:center;gap:3px;margin-left:auto;border:1px solid var(--line2);background:var(--paper);padding:2px 3px}
.doc-zoom button{border:1px solid var(--line);background:var(--paper2);width:26px;height:24px;padding:0;font:700 15px/1 var(--mono);color:var(--ink2)}
.doc-zoom button:hover{background:var(--ink);color:var(--paper)}
.doc-zoom span{min-width:48px;text-align:center;font:12px var(--mono);color:var(--ink2)}
.legend{display:flex;gap:9px;margin-left:0;flex-wrap:wrap;font-size:13px;color:var(--ink2)}
.lg{display:inline-block;width:16px;border-bottom:2px solid;vertical-align:middle;margin-right:3px}
.lg-bad{border-color:var(--red)}.lg-good{border-color:var(--green)}.lg-ev{border-color:var(--blue);border-bottom-style:dotted}
.document-scroll{flex:1;min-height:0;overflow:auto;padding:22px 24px 80px}
.paper{max-width:830px;margin:0 auto;position:relative;background:var(--paper);border:1px solid #8e8067;box-shadow:4px 4px 0 rgba(33,30,23,.08);padding:20px 30px 34px 46px;background-image:linear-gradient(90deg,transparent 35px,rgba(169,51,36,.20) 35px,rgba(169,51,36,.20) 36px,transparent 36px)}
.paper-head{border-bottom:3px double var(--ink);padding:0 0 9px;margin:0 0 13px;display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}
.paper-title{font:700 16px var(--serif);letter-spacing:.12em}
.paper-meta{font:9px var(--mono);color:var(--ink3);margin-left:auto}
.paper pre{white-space:pre-wrap;word-break:break-word;margin:0;font:14px/1.95 var(--serif);color:var(--ink);text-align:justify;font-size:calc(24px * var(--doc-zoom,1))}
.page-mark{display:inline-block;margin:13px 0 5px;padding:0 7px;border:1px solid var(--line2);background:var(--paper2);color:var(--ink2);font:9px var(--mono);letter-spacing:.08em}
mark{background:transparent;border-bottom:2px solid var(--blue);padding:1px 0;cursor:pointer;border-radius:1px;transition:background .12s}
mark.adverse{border-color:var(--red);background:var(--red-bg)}
mark.protection{border-color:var(--green);background:var(--green-bg)}
mark.flash{background:var(--amber-bg);box-shadow:0 0 0 2px rgba(184,129,14,.35)}

/* ===== 发现清单 ===== */
.findings{min-height:0;display:flex;flex-direction:column;overflow:hidden;background:var(--pane);border-left:1px solid var(--line2)}
.findings .pane-head{background:rgba(239,231,211,.95)}
.findings-headline{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap}
.findings-headline b{font:700 13px var(--serif);letter-spacing:.06em}
.findings-headline span{font:9px var(--mono);color:var(--ink3)}
.listcount{margin-left:auto;font:9px var(--mono);color:var(--ink3)}
.filters{display:flex;gap:5px;margin-top:7px;flex-wrap:wrap}
.filters button{border:1px solid var(--line2);background:var(--paper);padding:3px 7px;font-size:9.5px;color:var(--ink2);box-shadow:1px 1px 0 rgba(33,30,23,.04)}
.filters button.on{background:var(--ink);color:var(--paper);border-color:var(--ink)}
.findings-list{flex:1;min-height:0;overflow-y:auto;padding:12px 12px 60px;display:flex;flex-direction:column;gap:9px}
.card{border:1px solid var(--line);border-left:4px solid var(--line2);background:var(--card);padding:10px 11px 9px;box-shadow:2px 2px 0 rgba(33,30,23,.04);cursor:pointer;scroll-margin:10px;transition:transform .12s,box-shadow .12s}
.card:hover{transform:translateY(-1px);box-shadow:var(--hard)}
.card.adverse{border-left-color:var(--red)}
.card.protection{border-left-color:var(--green)}
.card.adopt{border-left-color:var(--red)}
.card.downgrade{border-left-color:var(--amber-br)}
.card.drop{border-left-color:#9e927b}
.card.hold{border-left-color:#d29b28}
.card header{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font:9.5px var(--mono);color:var(--ink2)}
.card .idx{width:16px;height:16px;display:inline-grid;place-items:center;border:1px solid var(--line2);background:var(--paper2);color:var(--ink2);font-size:8px}
.card .rule{color:var(--blue);font-weight:700;letter-spacing:.04em}
.pill{font-size:9px;padding:0 5px;border:1px solid var(--line2);color:var(--ink3);background:var(--paper)}
.pill.sev-critical{color:var(--red);border-color:var(--red);background:var(--red-bg)}
.pill.sev-major{color:var(--amber);border-color:var(--amber-br);background:var(--amber-bg)}
.pill.sev-minor{color:var(--gray);background:var(--gray-bg)}
.pill.dir-adverse{color:#fff8ec;background:var(--red);border-color:var(--red)}
.pill.dir-protection{color:#fff8ec;background:var(--green);border-color:var(--green)}
.stamp{font:700 8.5px var(--mono);letter-spacing:.08em;padding:1px 6px;border:2px double;margin-left:auto}
.st-adopt{color:var(--red);border-color:var(--red)}
.st-downgrade,.st-hold{color:var(--amber);border-color:var(--amber-br)}
.st-drop{color:var(--gray);border-color:#a89a7c}
.st-protection{color:var(--green);border-color:var(--green)}
.st-pending{color:var(--ink3);border-color:var(--line2)}
.card h3{margin:7px 0 4px;font:700 13.5px/1.35 var(--sans);letter-spacing:.01em}
.claim{margin:0 0 6px;font-size:10.5px;line-height:1.65;color:var(--ink2)}
.card .fold{margin-top:7px;border-top:1px dashed var(--line);padding-top:5px}
.card .fold summary{display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;font-size:16px;color:var(--blue);list-style:none}
.card .fold summary::-webkit-details-marker{display:none}
.fold-hint{font:9px var(--mono);color:var(--ink3);text-align:right}
.fold-body{padding-top:5px}
.card-reason{margin:3px 0 0;color:var(--amber)}
.card-detail{display:none}
.card.open .card-detail{display:block}
.card-toggle{display:block;margin-left:2px;padding:2px 7px;border:1px solid var(--line2);background:var(--paper);font:12px var(--mono);color:var(--blue);cursor:pointer;white-space:nowrap}
.card-toggle:hover{color:var(--red);border-color:var(--red)}
.card.open .card-toggle{color:var(--ink3);background:var(--paper2)}
blockquote{margin:0 0 5px;padding:5px 8px;border-left:2px solid var(--line2);background:var(--paper2);font:11px/1.65 var(--serif);color:var(--ink)}
.meta{margin:0 0 2px;font:9px var(--mono);color:var(--blue)}
.basis{margin:0;font-size:9.5px;line-height:1.5;color:var(--ink3)}
.citations{display:flex;flex-wrap:wrap;gap:3px;align-items:center;margin-top:5px}
.cite-label{font-size:8.5px;color:var(--ink3);letter-spacing:.05em}
.cite{display:inline-block;padding:1px 5px;border:1px solid #c9d8c9;border-radius:999px;background:#eef5ee;color:#1d5b3a;font-size:9px;text-decoration:none;line-height:1.6}
.cite:hover{background:#dcecdc}
.cite.tier-demonstration{border-color:#cfd9e8;background:#f0f4fa;color:#274b78}
.cite.tier-industry{border-color:#e3d8c5;background:#faf6ed;color:#6b4e1f}
.cite-note{flex-basis:100%;font-size:8.5px;line-height:1.5;color:var(--ink3)}
.no-source{margin:5px 0 0;font-size:9px;color:#8a6100}
.votes{margin-top:7px;border-top:1px dashed var(--line);padding-top:6px}
.vote{display:flex;gap:5px;align-items:baseline;flex-wrap:wrap;font:9.5px var(--mono);color:var(--ink2)}
.vote .who{min-width:38px;color:var(--ink3)}
.vote .num{font-weight:700}
.vote .num.pos{color:var(--green)}.vote .num.neg{color:var(--red)}
.vote .grade{color:var(--ink2)}
.reason{margin:2px 0 5px 43px;font-size:9.5px;line-height:1.55;color:var(--ink2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.decision{margin-top:4px;font-size:10px;font-family:var(--mono);font-weight:700}
.decision.adopt{color:var(--red)}.decision.downgrade,.decision.hold{color:var(--amber)}.decision.drop{color:var(--gray)}
.decision-reason{margin-top:2px;font-size:9px;line-height:1.5;color:var(--ink3)}
.errors{margin:3px 0 0 14px;padding:0;color:var(--red);font-size:9px;line-height:1.5}
.errors li{margin:0}
.revision{margin-top:7px;padding:7px 8px;border:1px solid #e6d8b8;background:#fcf8ec}
.rev-head{display:flex;justify-content:space-between;gap:5px;align-items:baseline;font-size:9px;color:#6b4e1f;letter-spacing:.05em}
.rev-head em{font-style:normal;font-size:8px;color:#8d8067}
.revision ol{margin:4px 0 3px 14px;padding:0;font-size:9.5px;line-height:1.55;color:#3f3a31}
.revision li{margin:1px 0}
.rev-side{margin:2px 0 1px;font-size:8.5px;line-height:1.5;color:#6b6254}
.rev-meta{margin:1px 0 0;font-size:8px;color:#8d8067;text-align:right}
.pending{margin-top:6px;font-size:9.5px;color:var(--ink3);font-style:italic}
.empty{padding:40px 15px;text-align:center;color:var(--ink2);border:1px dashed var(--line2);background:var(--paper)}

/* 大字校准：先保证可读性，再谈密度。微标签不再低于 14px。 */
body{font-size:22px;line-height:1.7}
.brand-title h1{font-size:32px}
.brand-sub{font-size:15px}
.brand-desc{font-size:15px;line-height:1.55}
.mode-chip{font-size:14px}
.action-link{font-size:15px;padding:7px 12px}
.contract-name{font-size:22px}
.hashchip,.docmeta,.runmeta{font-size:14px}
.stat .n{font-size:48px}
.stat .l{font-size:17px}
.stat-extra{font-size:14px;padding:0 14px}
.agents-head{font-size:15px}
.chip-amber{font-size:14px}
.agent-row{font-size:15px}
.agent-name{font-size:14px;padding:2px 8px}
.agent-model{font-size:14px;padding:2px 8px}
.agent-duty{font-size:14px}
.rulechip,.weights{font-size:13px}
.thesis{font-size:17px}
.flow-step{font-size:15px;padding:10px 4px}
.flow-step b{font-size:12px}
.rail-title{font-size:14px}
.rail-title b{font-size:20px}
.rail-block .plan-head strong{font-size:16px}
.rail-block .plan-status{font-size:14px}
.rail-block .sub{font-size:14px;line-height:1.6}
.rail-block .plan-msg{font-size:15px}
.upload-row input[type=file]{font-size:14px}
.upload-row button,.plan-actions button,.check-head button{font-size:15px;padding:7px 11px}
.plan-actions .sub{font-size:13.5px}
.plan-kv{font-size:14px;padding:7px 8px}
.plan-section{font-size:14.5px}
.plan-section b{font-size:13.5px}
.plan-chip{font-size:13.5px;padding:2px 8px}
.focus-chips{gap:7px}
.focus-chips label{font-size:15px;padding:5px 9px}
.focus-chips input{width:15px;height:15px}
.progress-box .progress-top{font-size:14px}
.progress-msg{font-size:14px}
.progress-errors{font-size:13.5px}
.check-msg{font-size:14px}
.check-grid{gap:9px}
.check-card{font-size:13.5px;padding:8px 9px}
.check-card .kv{font-size:12px}
.check-card .retry{font-size:13px;padding:3px 8px}
.audit-line{font-size:13.5px}
.ph-title{font-size:17px}
.ph-eyebrow{font-size:13.5px}
.legend{font-size:13px}
.paper-title{font-size:23px}
.paper-meta{font-size:13.5px}
.paper pre{font-size:calc(24px * var(--doc-zoom,1));line-height:1.85}
.findings-headline b{font-size:22px}
.listcount{font-size:14px}
.filters button{font-size:14px;padding:6px 10px}
.doc-zoom button{width:34px;height:32px;font-size:17px}
.doc-zoom span{min-width:56px;font-size:14px}
.card header{font-size:14px}
.card .idx{width:22px;height:22px;font-size:12px}
.card .rule{font-size:14px}
.pill{font-size:13px;padding:1px 7px}
.stamp{font-size:12.5px;padding:2px 9px}
.card-toggle{font-size:14px;padding:3px 8px}
.card h3{font-size:28px;line-height:1.35;margin:11px 0 8px}
.claim{font-size:21px;line-height:1.6}
blockquote{font-size:23px;line-height:1.7;padding:9px 12px}
.meta{font-size:15px}
.basis{font-size:16px}
.cite-label{font-size:13.5px}
.cite{font-size:14.5px;padding:3px 9px}
.cite-note{font-size:13.5px}
.no-source{font-size:14.5px}
.vote{font-size:14.5px}
.vote .who{min-width:56px}
.reason{font-size:14.5px;margin-left:63px}
.decision{font-size:15.5px}
.decision-reason{font-size:14px}
.errors{font-size:14px}
.card .fold{margin-top:11px;padding-top:9px}
.card .fold summary{font-size:16px}
.fold-hint{font-size:14px}
.rev-head{font-size:14px}
.rev-head em{font-size:13px}
.revision ol{font-size:14.5px}
.rev-side{font-size:13.5px}
.rev-meta{font-size:13px}
.pending{font-size:17px}
.empty{font-size:18px}

@media (max-width:1500px){
  .workbench{grid-template-columns:300px minmax(0,1fr) 440px}
  .brand-desc{display:none}
}
@media (max-width:1200px){
  body{overflow:auto}
  .app{height:auto;min-height:100vh}
  .topbar{position:relative}
  .dash{grid-template-columns:1fr}
  .agents{display:none}
  .workbench{display:flex;flex-direction:column}
  .rail{border-right:0;border-bottom:1px solid var(--line2);display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start;padding:10px 12px 20px}
  .rail-title{grid-column:1/-1}
  .rail-block{margin:0}
  .reader{min-height:70vh}
  .findings{min-height:70vh;border-left:0;border-top:1px solid var(--line2)}
  .findings-list{max-height:none;overflow:visible}
  .document-scroll{max-height:70vh}
}
@media (max-width:720px){
  html,body{width:100%;max-width:100%;overflow-x:hidden}
  .app,.topbar,.workbench,.reader,.findings,.rail{width:100%;max-width:100vw}
  .topbar{padding:0 11px 9px}
  .brand-title h1{font-size:16px}
  .brand{min-width:0;flex:1 1 100%}
  .top-actions{width:100%;margin-left:0;justify-content:flex-start}
  .top-actions .mode-chip:first-child{display:none}
  .top-actions .mode-chip{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .contract-row{gap:6px}
  .contract-name{font-size:13px;flex:1 1 100%}
  .docmeta,.runmeta{display:none}
  .hashchip{font-size:9px;max-width:100%}
  .stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));width:100%;overflow:visible;padding:7px 2px 12px}
  .stat{flex:none;min-width:0;padding:0 3px}
  .stat:nth-child(n+5){border-top:1px solid var(--line);padding-top:5px;margin-top:4px}
  .stat-extra{grid-column:1/-1;border-left:0;border-top:1px solid var(--line);padding:5px 3px 0;text-align:center;white-space:normal}
  .stat .s{display:none}
  .stat .n{font-size:17px}
  .flowbar{overflow-x:auto;width:100%}
  .flow-step{min-width:70px}
  .rail{display:block}
  .rail-block{width:100%;max-width:100%}
  .upload-row{min-width:0}
  .upload-row input[type=file]{width:100%;max-width:100%}
  .focus-chips label{max-width:100%}
  .plan-grid{grid-template-columns:1fr 1fr}
  .check-grid{grid-template-columns:1fr}
  .paper{padding:14px 15px 24px 28px}
  .paper pre{font-size:13px}
  .findings-list{padding:10px}
  .filters button{font-size:9px}
}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation:none!important;transition:none!important}
}
`;
