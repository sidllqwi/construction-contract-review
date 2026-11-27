import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buildReportData } from "./review/data";
import { renderPage } from "./web/page-v2";

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const contract = flag("contract");
const out = resolve(flag("out") ?? "out/report.html");

const data = buildReportData(contract);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, renderPage(data), "utf8");
console.log(`已生成 ${out}`);
console.log(
  `合同 ${data.file}（${data.hash.slice(0, 12)}）· 条款 ${data.clauses.length} 条 · 命中 ${data.findings.length} 条 · 已投票 ${
    data.findings.filter((f) => f.review).length
  } 条 · 有条文锚 ${data.findings.filter((f) => f.sourceCitations.length > 0).length} 条`,
);
