/** Sampling and estimation for back-check rounds. Pure. */
import { randomInt } from 'node:crypto';

/** `n` distinct positions in [0, population), every one equally likely (Floyd's algorithm). */
export function drawOffsets(
  population: number,
  n: number,
  pick: (max: number) => number = (max) => randomInt(max),
): number[] {
  const chosen = new Set<number>();
  for (let j = population - Math.min(n, population); j < population; j++) {
    const t = pick(j + 1);
    chosen.add(chosen.has(t) ? j : t);
  }
  return [...chosen];
}

/** 95% Wilson interval. Stays sensible for small samples and for 0% or 100%. */
export function wilson(p: number, n: number): [number, number] {
  const z = 1.96;
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** `outcomes` are the random-sample results; `removed` were deleted before anyone checked them. */
export function estimate(outcomes: (string | null)[], removed = 0) {
  const count = (o: string) => outcomes.filter((x) => x === o).length;
  const confirmed = count('confirmed');
  const needsCorrection = count('needs_correction');
  const notReached = count('not_reached');
  const pending = outcomes.filter((x) => x === null).length - removed;
  const judged = confirmed + needsCorrection;
  const sampled = outcomes.length;
  return {
    sampled,
    confirmed,
    needsCorrection,
    notReached,
    removed,
    pending,
    accuracy: judged ? confirmed / judged : null,
    interval: judged ? wilson(confirmed / judged, judged) : null,
    /** If every unverified record were wrong, or right. */
    bounds: sampled
      ? [confirmed / sampled, (sampled - needsCorrection) / sampled]
      : null,
  };
}

/** Combines rounds, weighting each by how many records it stands for. */
export function pool(
  rounds: { population: number; random: ReturnType<typeof estimate> }[],
) {
  const used = rounds.filter((r) => r.random.accuracy !== null);
  const total = used.reduce((sum, r) => sum + r.population, 0);
  if (!total) return null;
  let accuracy = 0;
  let spread = 0;
  for (const r of used) {
    const weight = r.population / total;
    const judged = r.random.confirmed + r.random.needsCorrection;
    accuracy += weight * r.random.accuracy!;
    spread += (weight * weight) / judged;
  }
  accuracy = Math.min(1, accuracy);
  return {
    accuracy,
    interval: wilson(accuracy, 1 / spread),
    rounds: used.length,
    population: total,
    pending: rounds.reduce((sum, r) => sum + r.random.pending, 0),
  };
}
