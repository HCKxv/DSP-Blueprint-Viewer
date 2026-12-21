/** 并发执行 worker，同时最多 limit 个（顺序不保证） */
export async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  if (!items.length) return
  let next = 0
  const run = async (): Promise<void> => {
    for (;;) {
      const index = next++
      if (index >= items.length) return
      await worker(items[index])
    }
  }
  const lanes = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: lanes }, () => run()))
}