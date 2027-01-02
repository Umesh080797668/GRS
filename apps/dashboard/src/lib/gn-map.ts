export type Boundary = { d: string; n: string; r: [number, number][][]; c?: string };

/** Ignores case, spacing and punctuation, so "Kotte - East" matches "Kotte East". */
export const normalise = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export const districtFile = (district: string) => `/geo/${district.toLowerCase().replace(/[^a-z]/g, '')}.json`;

// The same word written in English or Sinhala, in either the area list or the boundary files.
const WORDS: Record<string, string> = {
  upper: 'ihala', ihala: 'ihala', ihalagama: 'ihala', uda: 'ihala', udagama: 'ihala',
  lower: 'pahala', pahala: 'pahala', pahalagama: 'pahala', pahatha: 'pahala', palle: 'pahala', pallegama: 'pahala',
  north: 'north', uthura: 'north', uturu: 'north',
  south: 'south', dakuna: 'south', dakunu: 'south',
  east: 'east', negenahira: 'east',
  west: 'west', batahira: 'west', basnahira: 'west',
  central: 'central', centre: 'central', center: 'central', middle: 'central', meda: 'central', madhyama: 'central',
  town: 'town', nagaraya: 'town',
  new: 'new', aluth: 'new',
  old: 'old', parana: 'old',
  colony: 'colony', janapadaya: 'colony',
};

const NUMBERS: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', four: '4' };

// Areas that go by two unrelated names.
const ALIASES: Record<string, string> = {
  'kandy four gravets': 'gangawata korale',
  moneragala: 'monaragala',
};

/** Sinhala names are romanised in several ways ("Sooriya"/"Suriya", "Watta"/"Vatta"). */
const fold = (word: string) => word
  .replace(/th/g, 't').replace(/dh/g, 'd').replace(/w/g, 'v')
  .replace(/oo/g, 'u').replace(/ee/g, 'i')
  .replace(/(\p{L})\1+/gu, '$1');

/** A looser key than `normalise`: translates direction words and evens out spellings. */
export function canonical(name: string) {
  const lower = name.trim().toLowerCase();
  const words = (ALIASES[lower] ?? lower).replace(/&/g, ' and ').split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && w !== 'no' && w !== 'division');
  const base: string[] = [];
  const qualifiers: string[] = [];
  for (const word of words) {
    if (Object.hasOwn(WORDS, word)) qualifiers.push(WORDS[word]);
    else base.push(Object.hasOwn(NUMBERS, word) ? NUMBERS[word] : fold(word.replace(/^0+(?=\d)/, '')));
  }
  // "Upper Kotte" and "Kotte Upper" are the same place.
  return `${base.join('')}|${qualifiers.sort().join('')}`;
}

const TIERS: ((name: string) => string)[] = [
  normalise,
  canonical,
  (name) => canonical(name.replace(/\(.*?\)/g, ' ')),
  (name) => {
    const inside = /\((.*?)\)/.exec(name)?.[1];
    return inside ? canonical(inside) : canonical(name);
  },
];

/**
 * Pairs map outlines with rows of the area list, strictest rule first. A pair is made only when
 * one outline and one row share a key, so an unclear name stays unlinked instead of guessing.
 */
export function linkByName<T>(outlines: string[], rows: T[], namesOf: (row: T) => string[]) {
  const linked = new Map<number, T>();
  const used = new Set<T>();
  for (const keyOf of TIERS) {
    const byKey = new Map<string, number[]>();
    outlines.forEach((name, i) => {
      if (!linked.has(i)) byKey.set(keyOf(name), [...(byKey.get(keyOf(name)) ?? []), i]);
    });
    const wanted = new Map<string, T[]>();
    for (const row of rows) {
      if (used.has(row)) continue;
      for (const k of new Set(namesOf(row).filter(Boolean).map(keyOf))) wanted.set(k, [...(wanted.get(k) ?? []), row]);
    }
    for (const [k, found] of wanted) {
      const hits = byKey.get(k);
      if (found.length === 1 && hits?.length === 1 && !used.has(found[0]) && !linked.has(hits[0])) {
        linked.set(hits[0], found[0]);
        used.add(found[0]);
      }
    }
  }
  return linked;
}

/** Links each boundary to an area by DS and then GN name. */
export function matchAreas<T extends { gnId: string; dsName: string; name: string; gnName?: string }>(
  boundaries: Boundary[],
  areas: T[],
) {
  const mapDs = [...new Set(boundaries.map((b) => b.d))];
  const dsLinks = linkByName(mapDs, [...new Set(areas.map((a) => a.dsName))], (ds) => [ds]);
  const matched = new Map<number, T>();
  for (const [dsIndex, dsName] of dsLinks) {
    const indexes = boundaries.flatMap((b, i) => (b.d === mapDs[dsIndex] ? [i] : []));
    const links = linkByName(
      indexes.map((i) => boundaries[i].n),
      areas.filter((a) => a.dsName === dsName),
      (a) => [a.name, a.gnName ?? ''],
    );
    for (const [i, area] of links) matched.set(indexes[i], area);
  }
  const placed = new Set(matched.values());
  return { matched, unmatched: areas.filter((a) => !placed.has(a)) };
}

/**
 * The value saved in a GN division's `gnCode` for each outline: the official code if the file has one,
 * otherwise "District/DS/GN", numbered where the files repeat a name.
 */
export function outlineKeys(boundaries: Boundary[], district: string) {
  const seen = new Map<string, number>();
  return boundaries.map((b) => {
    if (b.c) return b.c;
    const name = `${district}/${b.d}/${b.n}`;
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count > 1 ? `${name}#${count}` : name;
  });
}

/** Links by saved code first; only the areas and outlines left over are paired by name. */
export function linkOutlines<T extends { gnId: string; gnCode: string | null; dsName: string; name: string }>(
  boundaries: Boundary[],
  areas: T[],
  district: string,
) {
  const keys = outlineKeys(boundaries, district);
  // A code saved before the files carried official codes is still a "District/DS/GN" key.
  const oldKeys = outlineKeys(boundaries.map((b) => ({ ...b, c: undefined })), district);
  const byCode = new Map<string, number>();
  keys.forEach((k, i) => byCode.set(oldKeys[i], i).set(k, i));

  const matched = new Map<number, T>();
  for (const area of areas) {
    const i = area.gnCode ? byCode.get(area.gnCode) : undefined;
    if (i !== undefined) matched.set(i, area);
  }
  const placed = new Set(matched.values());
  const free = boundaries.flatMap((_, i) => (matched.has(i) ? [] : [i]));
  const byName = matchAreas(free.map((i) => boundaries[i]), areas.filter((a) => !placed.has(a)));
  for (const [j, area] of byName.matched) matched.set(free[j], area);
  return { matched, unmatched: byName.unmatched, keys };
}

export type CoverageBand = 'unsurveyed' | 'low' | 'mid' | 'high';

/** No house listed or none finished counts as unsurveyed. */
export function coverageBand(households: number, done: number): CoverageBand {
  if (!households || !done) return 'unsurveyed';
  const share = done / households;
  return share < 0.5 ? 'low' : share < 0.9 ? 'mid' : 'high';
}

/** Rounded down, so an area is never shown as 100% while a house is left. */
export const coveragePercent = (households: number, done: number) =>
  households ? Math.floor((done / households) * 100) : 0;
