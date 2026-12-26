export const REPEAT_THRESHOLD = 3;

export interface Mistake {
  gnId: string;
  reason: string;
}

/** Area and reason pairs seen often enough to be worth a correction. */
export function repeatedMistakes(rows: Mistake[]) {
  const counts = new Map<string, Mistake & { count: number }>();
  for (const { gnId, reason } of rows) {
    const key = `${gnId}|${reason}`;
    const item = counts.get(key) ?? { gnId, reason, count: 0 };
    item.count += 1;
    counts.set(key, item);
  }
  return [...counts.values()].filter((c) => c.count >= REPEAT_THRESHOLD).sort((a, b) => b.count - a.count);
}
