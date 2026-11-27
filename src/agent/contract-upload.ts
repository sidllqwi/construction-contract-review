import { mkdirSync, writeFileSync } from "node:fs";
import { basename, extname, resolve, sep } from "node:path";
import { parseContract } from "../parse/contract";

export const MAX_UPLOAD_BYTES = 500_000;
const ALLOWED_EXT = new Set([".md", ".markdown", ".txt"]);
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

export class UploadError extends Error {
  constructor(
    public readonly code:
      | "UPLOAD_EMPTY"
      | "UPLOAD_TOO_LARGE"
      | "UPLOAD_BINARY"
      | "UPLOAD_BAD_EXTENSION"
      | "UPLOAD_NO_CLAUSES"
      | "UPLOAD_BAD_NAME",
    message: string,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

export function safeUploadName(filename: string): string {
  const rawBase = basename(String(filename ?? "")).replace(/[\\/]/g, "");
  const ext = extname(rawBase).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    throw new UploadError("UPLOAD_BAD_EXTENSION", "只接受 .md / .markdown / .txt 合同");
  }
  const stem = rawBase
    .slice(0, rawBase.length - ext.length)
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}._-]+/gu, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 80);
  if (!stem) throw new UploadError("UPLOAD_BAD_NAME", "文件名不合法");
  return `${stem}${ext}`;
}

export interface UploadResult {
  contractId: string;
  contractFile: string;
  contractPath: string;
  hash: string;
  pages: number;
  clauses: number;
  bytes: number;
}

/** 上传内容先解析、再按内容 hash 落盘；路径只由 hash 和安全文件名组成。 */
export function storeUploadedContract(
  filename: string,
  text: string,
  options: { dir?: string } = {},
): UploadResult {
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new UploadError("UPLOAD_EMPTY", "合同内容为空");
  }
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > MAX_UPLOAD_BYTES) {
    throw new UploadError("UPLOAD_TOO_LARGE", `合同超过 ${MAX_UPLOAD_BYTES} 字节上限`);
  }
  if (CONTROL_CHARS.test(text)) {
    throw new UploadError("UPLOAD_BINARY", "合同里含二进制控制字符，疑似不是文本合同");
  }

  const parsed = parseContract(text);
  if (parsed.tree.clauses.length === 0) {
    throw new UploadError("UPLOAD_NO_CLAUSES", "没有解析出任何条款；请检查是否缺少条款编号/分节标题");
  }

  const safeName = safeUploadName(filename);
  const root = resolve(options.dir ?? "out/uploads");
  const contractDir = resolve(root, parsed.contentHash);
  if (!contractDir.startsWith(`${root}${sep}`)) {
    throw new UploadError("UPLOAD_BAD_NAME", "合同路径越界");
  }
  mkdirSync(contractDir, { recursive: true });
  const contractPath = resolve(contractDir, safeName);
  if (!contractPath.startsWith(`${contractDir}${sep}`)) {
    throw new UploadError("UPLOAD_BAD_NAME", "合同文件名越界");
  }
  writeFileSync(contractPath, text, "utf8");

  return {
    contractId: parsed.contentHash,
    contractFile: safeName,
    contractPath,
    hash: parsed.contentHash,
    pages: parsed.pages.length,
    clauses: parsed.tree.clauses.length,
    bytes,
  };
}
