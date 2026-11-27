import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const contracts = [
  {
    name: "北京-东城合同-DC02-2025",
    title: "北京市东城区 2025 年实际签约建设工程施工合同（节选）",
    source:
      "http://www.ccgp-beijing.gov.cn/content_file/xxgg/qjxxgg/qjhtgg/2025/4/9a6aecaba9fe4f97a4f97014a38f245e.pdf",
    pages: [
      [7, 11],
      [102, 172],
    ],
    note: "合同协议书（PDF 第 7–11 页）+ 专用合同条款（PDF 第 102–172 页）；通用合同条款和附件未纳入。",
  },
  {
    name: "六安-建设工程施工合同-GF2017",
    title: "六安市实际签约建设工程施工合同（节选）",
    source:
      "https://www.luan.gov.cn/group1/M00/0B/5B/wKgSGWOAF3GAQ3ReABLBxIFpES4373.pdf",
    pages: [
      [4, 8],
      [10, 82],
    ],
    note: "合同协议书（PDF 第 4–8 页）+ 专用合同条款（PDF 第 10–82 页）；通用合同条款和附件未纳入。",
  },
];

function normalizeLines(pageText, state) {
  return pageText
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/\u00a0/g, " ").trimEnd())
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      // 去掉页眉/页脚里的裸页码，保留正文里的条款号。
      if (/^[-\s]*\d{1,3}[-\s]*$/.test(trimmed)) return false;
      return true;
    })
    .map((line) => {
      const trimmed = line.trim();
      if (/^第三部分\s*专用合同条款/.test(trimmed)) state.inSpecial = true;
      // 只有专用合同条款里的“1. 一般约定”是章节标题；
      // 协议书里的“1.工程名称”不是，不能误加 ## 变成假章节。
      const section = trimmed.match(/^(\d{1,2})\.\s*([^\d].*)$/);
      if (state.inSpecial && section && section[2].length <= 40) {
        return `## ${section[1]}. ${section[2]}`;
      }
      return trimmed;
    });
}

function convert(spec) {
  const inputPath = resolve(root, "samples/public", `${spec.name}.txt`);
  const outputPath = resolve(root, "samples/public", `${spec.name}.md`);
  const raw = readFileSync(inputPath, "utf8");
  const pages = raw.split("\f");
  const selected = new Set();
  for (const [from, to] of spec.pages) {
    for (let p = from; p <= to; p += 1) selected.add(p);
  }

  const body = [];
  const state = { inSpecial: false };
  for (const pageNumber of [...selected].sort((a, b) => a - b)) {
    const page = pages[pageNumber - 1] ?? "";
    body.push(`【第 ${pageNumber} 页】`);
    body.push(...normalizeLines(page, state));
    body.push("");
  }

  const header = [
    `# ${spec.title}`,
    "",
    `> 公开来源：${spec.source}`,
    `> 节选说明：${spec.note}`,
    "> 本文件由 PDF 文本层提取并做页码/章节归一化；只保留合同协议书与专用合同条款，原文词句未改写。",
    "> 仅用于本地规则回归与证据核验，不对外重新发布合同中的个人或联系信息。",
    "",
  ];

  writeFileSync(outputPath, [...header, ...body].join("\n"), "utf8");
  const clauseLines = body.filter((line) => /^\d+(?:\.\d+)+\s+\S/.test(line)).length;
  console.log(`${spec.name}: pages=${selected.size} clauseLines=${clauseLines} -> ${outputPath}`);
}

for (const spec of contracts) convert(spec);
