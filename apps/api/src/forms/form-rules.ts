/** Pure rules that keep form versions valid and comparable. */
export const QUESTION_TYPES = ['text', 'number', 'yesno', 'single', 'multi'] as const;

export const SDA_TARGETS = ['sda_profile', 'sda_school', 'sda_institute', 'sda_plan', 'sda_activity', 'sda_upcoming'] as const;
export type SdaTarget = (typeof SDA_TARGETS)[number];
export const FORM_TARGETS = ['client', 'household', ...SDA_TARGETS] as const;
export type FormTarget = (typeof FORM_TARGETS)[number];

export interface Label { en: string; si?: string; ta?: string }
export interface Question {
  key: string;
  type: (typeof QUESTION_TYPES)[number];
  label: Label;
  required?: boolean;
  options?: { code: string; label: Label }[];
}

const KEY = /^[a-z][a-z0-9_]{0,39}$/;

const complete = (l?: Label) => !!(l?.en?.trim() && l.si?.trim() && l.ta?.trim());

export function questionError(questions: Question[]): string | null {
  if (!Array.isArray(questions) || questions.length < 1 || questions.length > 30) return 'A form needs 1 to 30 questions';
  const keys = new Set<string>();
  for (const q of questions) {
    if (!q || !KEY.test(q.key ?? '') || keys.has(q.key)) return `Invalid or repeated key: ${q?.key}`;
    keys.add(q.key);
    if (!QUESTION_TYPES.includes(q.type)) return `Unknown type for ${q.key}`;
    if (!complete(q.label)) return `${q.key} needs a label in English, Sinhala and Tamil`;
    if (q.type === 'single' || q.type === 'multi') {
      const codes = (q.options ?? []).map((o) => o?.code);
      if (codes.length < 2 || codes.some((c) => !KEY.test(c ?? '')) || new Set(codes).size !== codes.length)
        return `${q.key} needs at least 2 options with unique codes`;
      if (q.options!.some((o) => !complete(o.label))) return `${q.key} has an option without an English, Sinhala or Tamil label`;
    }
  }
  return null;
}

/** A published key must keep its type and option codes. New questions need new keys. */
export function comparabilityError(next: Question[], published: Question[][]): string | null {
  const shape = (q: Question) =>
    `${q.type}:${q.type === 'single' || q.type === 'multi' ? (q.options ?? []).map((o) => o.code).sort().join(',') : ''}`;
  for (const q of next) {
    for (const old of published) {
      const before = old.find((o) => o.key === q.key);
      if (before && shape(before) !== shape(q))
        return `"${q.key}" was already published with a different type or options. Use a new key.`;
    }
  }
  return null;
}

/** Keeps only answers that match the version's questions. */
export function cleanAnswers(questions: Question[], answers: Record<string, unknown>) {
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const q of questions) {
    const v = answers?.[q.key];
    const codes = new Set((q.options ?? []).map((o) => o.code));
    if (q.type === 'text' && typeof v === 'string' && v.trim()) out[q.key] = v.trim().slice(0, 500);
    else if (q.type === 'number' && typeof v === 'number' && Number.isFinite(v)) out[q.key] = v;
    else if (q.type === 'yesno' && typeof v === 'boolean') out[q.key] = v;
    else if (q.type === 'single' && typeof v === 'string' && codes.has(v)) out[q.key] = v;
    else if (q.type === 'multi' && Array.isArray(v)) {
      const picked = [...new Set(v.filter((c): c is string => typeof c === 'string' && codes.has(c)))];
      if (picked.length) out[q.key] = picked;
    }
  }
  return out;
}

/** Keys whose answers differ. Option order in multi-choice does not count. */
export function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const same = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : (v ?? null));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => same(before[k]) !== same(after[k]));
}
