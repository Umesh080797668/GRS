import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import type { Question } from './form-rules';
import type { PrismaService } from '../prisma/prisma.service';

let crypto: FieldEncryptionService | null = null;
const cipher = () => (crypto ??= new FieldEncryptionService());

/** Throws when no key is configured: answers are never stored as plain text. */
export const sealAnswers = (answers: object) => cipher().encrypt(JSON.stringify(answers));
export const openAnswers = (stored: string): Record<string, unknown> => JSON.parse(cipher().decrypt(stored));

export type Lang = 'en' | 'si' | 'ta';
const YES_NO = { en: ['Yes', 'No'], si: ['ඔව්', 'නැත'], ta: ['ஆம்', 'இல்லை'] };
type Label = { en: string; si?: string; ta?: string };

/** Question and answer as readable text, one pair per answered question. */
export function readable(questions: Question[], answers: Record<string, unknown>, lang: Lang = 'en') {
  const text = (l: Label) => l[lang] || l.en;
  return questions
    .filter((q) => answers[q.key] !== undefined)
    .map((q) => {
      const one = (v: unknown) => {
        const option = q.options?.find((o) => o.code === v);
        if (option) return text(option.label);
        return typeof v === 'boolean' ? YES_NO[lang][v ? 0 : 1] : String(v);
      };
      const v = answers[q.key];
      const values = Array.isArray(v) ? v.map(one) : [one(v)];
      return { key: q.key, question: text(q.label), answer: values.join(', '), values };
    });
}

/** One export cell per client or household id. */
export async function answerCells(prisma: PrismaService, field: 'clientId' | 'householdId', ids: string[], lang: Lang) {
  const cells = new Map<string, string>();
  if (!prisma.formAnswer || !ids.length) return cells;
  const rows = await prisma.formAnswer.findMany({
    where: { [field]: { in: ids } },
    include: { form: true },
    orderBy: { updatedAt: 'asc' },
  });
  for (const r of rows) {
    const pairs = readable(r.form.questions as unknown as Question[], openAnswers(r.answers), lang);
    const cell = `v${r.form.version}: ${pairs.map((p) => `${p.question} = ${p.answer}`).join('; ')}`;
    cells.set(r[field]!, [cells.get(r[field]!), cell].filter(Boolean).join(' | '));
  }
  return cells;
}
