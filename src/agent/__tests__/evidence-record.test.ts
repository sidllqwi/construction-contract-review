import { describe, expect, it } from "vitest";
import { buildEvidenceRecord } from "../evidence-record";
import type { GradedVerdict } from "../../verify/grade";

const graded = [
  {
    verdict: { role: "clause", vote: 1 },
    grade: "A",
    weight: 1,
    detail: "引文可在原文逐字定位",
    hallucination: false,
  },
  {
    verdict: { role: "devil", vote: -1 },
    grade: "A",
    weight: 1,
    detail: "原文否定主张",
    hallucination: false,
  },
] as unknown as GradedVerdict[];

describe("buildEvidenceRecord", () => {
  it("保留底稿并写入 prompts / raw / graded / attempts", () => {
    const record = buildEvidenceRecord({
      base: { contentHash: "abc123", section: "第4条" },
      clause: { prompt: "clause-prompt", raw: "clause-raw", attempts: 1 },
      devil: { prompt: "devil-prompt", raw: "devil-raw", attempts: 2, error: "timeout" },
      graded,
    });

    expect(record.contentHash).toBe("abc123");
    expect(record.section).toBe("第4条");
    expect(record.prompts).toEqual({ clause: "clause-prompt", devil: "devil-prompt" });
    expect(record.raw).toEqual({ clause: "clause-raw", devil: "devil-raw" });
    expect(record.graded).toEqual([
      expect.objectContaining({ role: "clause", grade: "A", weight: 1 }),
      expect.objectContaining({ role: "devil", grade: "A", weight: 1 }),
    ]);
    expect(record.attempts).toEqual({ clause: 1, devil: 2 });
    expect(record.errors).toEqual(["devil: timeout"]);
  });

  it("没有错误时不伪造 errors", () => {
    const record = buildEvidenceRecord({
      base: {},
      clause: { prompt: "a", raw: "", attempts: 1 },
      devil: { prompt: "b", raw: "", attempts: 1 },
      graded: [],
    });
    expect(record.errors).toEqual([]);
    expect(record.raw).toEqual({ clause: "", devil: "" });
  });
});
