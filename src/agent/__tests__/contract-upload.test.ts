import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, storeUploadedContract, UploadError } from "../contract-upload";

const dir = mkdtempSync(join(tmpdir(), "contract-review-upload-"));
const raw = `# 上传测试合同

【第 1 页】

## 4. 质量保证金

4.1 发包人按工程价款结算总额的 5% 预留质量保证金。

## 7. 计量

7.1 工程量偏差在 ±10% 以内执行原综合单价。
`;

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("合同上传", () => {
  it("合法合同按 hash 落盘，并保留原始文件名", () => {
    const result = storeUploadedContract("测试合同.md", raw, { dir });
    expect(result.clauses).toBe(2);
    expect(result.pages).toBe(1);
    expect(result.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.contractFile).toBe("测试合同.md");
    expect(existsSync(result.contractPath)).toBe(true);
    expect(resolve(result.contractPath).startsWith(`${resolve(dir)}${process.platform === "win32" ? "\\" : "/"}`)).toBe(
      true,
    );
    expect(readFileSync(result.contractPath, "utf8")).toBe(raw);
  });

  it("同一内容复用同一 hash 目录，不产生第二份合同", () => {
    const a = storeUploadedContract("a.md", raw, { dir });
    const b = storeUploadedContract("b.md", raw, { dir });
    expect(a.contractPath).not.toBe(b.contractPath);
    expect(a.hash).toBe(b.hash);
  });

  it("拒绝空文件、二进制和超限文件", () => {
    expect(() => storeUploadedContract("empty.md", "  ", { dir })).toThrowError(/内容为空/);
    expect(() => storeUploadedContract("binary.md", "abc\u0000def", { dir })).toThrowError(/二进制/);
    expect(() => storeUploadedContract("big.md", "a".repeat(MAX_UPLOAD_BYTES + 1), { dir })).toThrowError(
      /上限/,
    );
  });

  it("拒绝不支持的后缀和没有条款的文本", () => {
    expect(() => storeUploadedContract("合同.pdf", raw, { dir })).toThrowError(UploadError);
    expect(() => storeUploadedContract("随便.txt", "这不是合同", { dir })).toThrowError(/条款/);
  });

  it("客户端文件名不能穿出上传目录", () => {
    const result = storeUploadedContract("../../evil.md", raw, { dir });
    expect(result.contractFile).toBe("evil.md");
    expect(resolve(result.contractPath).startsWith(`${resolve(dir)}${process.platform === "win32" ? "\\" : "/"}`)).toBe(
      true,
    );
  });
});
