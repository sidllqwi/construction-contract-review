/**
 * 有限的并发闸门：结果按输入顺序返回，同时最多跑 `limit` 个任务。
 * 用于把“同一条发现的条款派/反方”以及不同发现之间的模型调用并行起来，
 * 但不让一次审查把所有 loop 同时打到模型通道。
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, Math.floor(limit)), items.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await task(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** 默认同时核验 9 条发现（每条内部两票并行）；可用 REVIEW_CONCURRENCY 覆盖。 */
export function reviewConcurrency(raw = process.env.REVIEW_CONCURRENCY): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 9;
  return Math.min(12, Math.max(1, Math.floor(parsed)));
}
