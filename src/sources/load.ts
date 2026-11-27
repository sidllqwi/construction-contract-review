import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { load } from "js-yaml";
import { SourceDoc, type SourceDoc as SourceDocType } from "../contracts/review";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export interface LoadedSources {
  docs: SourceDocType[];
  byId: Map<string, SourceDocType>;
}

/**
 * 读 sources/*.yaml，补上 snapshotHash 并做 schema 校验。
 * snapshotHash 只由条文数组算，不信任 YAML 里手写的值。
 */
export function loadSources(path = "sources/base.yaml"): LoadedSources {
  const raw = load(readFileSync(resolve(path), "utf8")) as { sources?: unknown } | null;
  if (!raw || !Array.isArray(raw.sources)) throw new Error(`${path} 缺少 sources 数组`);

  const docs: SourceDocType[] = [];
  const byId = new Map<string, SourceDocType>();

  for (const item of raw.sources) {
    const doc = item as Record<string, unknown>;
    const articles = doc.articles;
    if (!Array.isArray(articles) || articles.length === 0) {
      throw new Error(`${String(doc.id ?? "?")} 没有条文，不能作为依据源`);
    }
    const computed = sha256(JSON.stringify(articles));
    if (typeof doc.snapshotHash === "string" && doc.snapshotHash !== computed) {
      throw new Error(
        `${String(doc.id)} 的 snapshotHash 与条文内容不一致：YAML=${doc.snapshotHash}，实际=${computed}`,
      );
    }
    const parsed = SourceDoc.parse({ ...doc, snapshotHash: computed });
    if (byId.has(parsed.id)) throw new Error(`依据源 ID 重复：${parsed.id}`);
    byId.set(parsed.id, parsed);
    docs.push(parsed);
  }

  return { docs, byId };
}

export function findArticle(doc: SourceDocType, no: string) {
  return doc.articles.find((a) => a.no === no);
}

export function sourceIndex(docs: SourceDocType[]) {
  return docs.map((d) => ({
    sourceId: d.id,
    title: d.title,
    issuer: d.issuer,
    version: d.version,
    effectiveFrom: d.effectiveFrom,
    url: d.url,
    tier: d.tier,
  }));
}
