export type Boundary = { d: string; n: string; r: [number, number][][] };

/** Ignores case, spacing and punctuation, so "Kotte - East" matches "Kotte East". */
export const normalise = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export const districtFile = (district: string) => `/geo/${district.toLowerCase().replace(/[^a-z]/g, '')}.json`;

/** Links each boundary to an area by DS and GN name. A name that fits two boundaries is left unmatched. */
export function matchAreas<T extends { gnId: string; dsName: string; name: string }>(
  boundaries: Boundary[],
  areas: T[],
) {
  const key = (ds: string, gn: string) => `${normalise(ds)}/${normalise(gn)}`;
  const found = new Map<string, number[]>();
  boundaries.forEach((b, i) => found.set(key(b.d, b.n), [...(found.get(key(b.d, b.n)) ?? []), i]));
  const matched = new Map<number, T>();
  const unmatched: T[] = [];
  for (const area of areas) {
    const hits = found.get(key(area.dsName, area.name));
    if (hits?.length === 1) matched.set(hits[0], area);
    else unmatched.push(area);
  }
  return { matched, unmatched };
}
