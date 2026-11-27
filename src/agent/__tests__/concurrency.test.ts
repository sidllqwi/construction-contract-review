import { describe, expect, it } from "vitest";
import { mapLimit, reviewConcurrency } from "../concurrency";

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

describe("mapLimit", () => {
  it("按输入顺序返回结果", async () => {
    const result = await mapLimit([3, 2, 1], 2, async (n) => {
      await tick(n);
      return n * 10;
    });
    expect(result).toEqual([30, 20, 10]);
  });

  it("同时运行的任务不超过上限", async () => {
    let active = 0;
    let peak = 0;
    await mapLimit(Array.from({ length: 9 }, (_, i) => i), 3, async () => {
      active += 1;
      peak = Math.max(peak, active);
      await tick();
      active -= 1;
    });
    expect(peak).toBe(3);
  });

  it("空数组不启动任务", async () => {
    let called = 0;
    const result = await mapLimit([], 3, async () => {
      called += 1;
    });
    expect(result).toEqual([]);
    expect(called).toBe(0);
  });
});

describe("reviewConcurrency", () => {
  it("默认 9，非法值回退 9，并限制在 1–12", () => {
    expect(reviewConcurrency(undefined)).toBe(9);
    expect(reviewConcurrency("0")).toBe(9);
    expect(reviewConcurrency("abc")).toBe(9);
    expect(reviewConcurrency("4")).toBe(4);
    expect(reviewConcurrency("20")).toBe(12);
  });
});
