import { drawOffsets, estimate, pool, wilson } from './rounds';

describe('back-check sampling', () => {
  it('draws distinct positions and never more than exist', () => {
    expect(new Set(drawOffsets(100, 20)).size).toBe(20);
    expect(drawOffsets(3, 10).sort()).toEqual([0, 1, 2]);
  });

  it('gives every record about the same chance', () => {
    const hits = Array<number>(10).fill(0);
    for (let i = 0; i < 20_000; i++) {
      for (const x of drawOffsets(10, 3)) hits[x]++;
    }
    for (const h of hits) expect(Math.abs(h / 20_000 - 0.3)).toBeLessThan(0.02);
  });

  it('keeps unreached records out of the rate but inside the bounds', () => {
    const e = estimate([
      ...Array<string>(8).fill('confirmed'),
      'needs_correction',
      'not_reached',
    ]);
    expect(e.accuracy).toBeCloseTo(8 / 9);
    expect(e.bounds).toEqual([0.8, 0.9]);
  });

  it('does not claim certainty from a small clean sample', () => {
    expect(wilson(1, 10)[0]).toBeCloseTo(0.72, 1);
    expect(estimate([null, null]).accuracy).toBeNull();
  });

  it('weights rounds by the records they stand for', () => {
    const all = (o: string) => estimate(Array<string>(10).fill(o));
    const out = pool([
      { population: 900, random: all('confirmed') },
      { population: 100, random: all('needs_correction') },
    ]);
    expect(out?.accuracy).toBeCloseTo(0.9);
    expect(pool([])).toBeNull();
  });
});
