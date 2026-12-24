/**
 * Pure helpers used by the export job service (no I/O, no Prisma).
 */
import {
  LookupTranslationMap,
  pickTrilingual,
  ReportLanguage,
} from './export-formatters';

/** A job whose worker died is picked up again after this long without finishing. */
export const STALE_RUNNING_MS = 15 * 60 * 1000;

/** Retry delay: 30 s, 2 min, 8 min ... with a little jitter, capped at 1 hour. */
export function retryDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const base = 30_000 * 4 ** Math.max(0, attempt - 1);
  return Math.min(base, 60 * 60 * 1000) + Math.floor(random() * 5_000);
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function computeRate(done: number, assigned: number): number {
  if (!assigned || assigned <= 0) return 0;
  return Math.round((done / assigned) * 1000) / 10;
}

export function pickLocalizedGeo(
  row: { nameEn: string; nameSi?: string | null; nameTa?: string | null },
  lang: ReportLanguage,
): string {
  if (lang === 'si') return (row.nameSi || row.nameEn).normalize('NFC');
  if (lang === 'ta') return (row.nameTa || row.nameEn).normalize('NFC');
  return row.nameEn.normalize('NFC');
}

export function translateOrRaw(
  map: LookupTranslationMap,
  category: string,
  code: string | null | undefined,
  lang: ReportLanguage,
): string {
  if (!code) return '';
  const entry = map.get(category)?.get(code);
  if (entry) {
    return pickTrilingual(entry, lang);
  }
  return String(code).normalize('NFC');
}
