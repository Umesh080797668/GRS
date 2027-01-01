'use client';

import { useEffect, useState } from 'react';
import { api, type FormAnswers, type FormTarget, type FormVersion, type SavedExtra } from '../lib/api';
import { useLanguage } from '../context/LanguageContext';
import { formText, pickLabel } from '../lib/formText';

interface Props {
  target: FormTarget;
  gnId?: string;
  /** Set when editing an existing record, to load its saved answers. */
  recordId?: string;
  /** SDA forms: the answers that came with the record. */
  saved?: SavedExtra;
  /** Called when the user changes an answer (not when saved ones load). */
  onEdit?: () => void;
  value: FormAnswers | null;
  onChange: (value: FormAnswers | null) => void;
}

/** The pilot or national extra questions of one form. */
export function ExtraQuestions({ target, gnId, recordId, saved: given, onEdit, value, onChange }: Props) {
  const { lang } = useLanguage();
  const [form, setForm] = useState<FormVersion | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [base, setBase] = useState<Record<string, unknown>>();

  const emit = (f: FormVersion, answers: Record<string, unknown>, loaded = base) =>
    onChange({
      formVersionId: f.id,
      answers,
      base: loaded,
      missing: f.questions.filter((q) => q.required && answers[q.key] === undefined).map((q) => pickLabel(q.label, lang)),
    });

  useEffect(() => {
    let stale = false;
    setFailed(false);
    (async () => {
      let saved: SavedExtra | null = given ?? null;
      let next: FormVersion | null = saved?.form ?? null;
      if (target.startsWith('sda_')) {
        next ??= (await api.getSdaForms())[target] ?? null;
      } else {
        saved = recordId ? (await api.getFormAnswers(target, recordId)).saved : null;
        next = saved?.form ?? null;
        if (!next) {
          const live = (await api.getActiveForms()).versions.filter((v) => v.target === target);
          next = live.find((v) => v.status === 'pilot' && v.pilotGnIds.includes(gnId ?? ''))
            ?? live.find((v) => v.status === 'national') ?? null;
        }
      }
      if (stale) return;
      setForm(next);
      setBase(saved?.answers);
      if (!next) return onChange(null);
      // Keep answers already typed for this version (for example from a loaded draft).
      emit(next, saved?.answers ?? (value?.formVersionId === next.id ? value.answers : {}), saved?.answers);
    })().catch(() => {
      if (stale) return;
      setForm(null);
      setFailed(true);
      // Block submit: required questions may exist that we could not load.
      onChange({ formVersionId: '', answers: {}, missing: [formText('loadFailed', lang)] });
    });
    return () => { stale = true; };
  }, [target, gnId, recordId, given, attempt]);

  if (failed) {
    return (
      <p role="alert">
        {formText('loadFailed', lang)}{' '}
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>{formText('retrySave', lang)}</button>
      </p>
    );
  }
  if (!form) return null;
  // After a submit the parent clears the value, which also clears these inputs.
  const answers = value?.formVersionId === form.id ? value.answers : {};
  const set = (key: string, v: unknown) => {
    const next = { ...answers, [key]: v };
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete next[key];
    emit(form, next);
    onEdit?.();
  };

  return (
    <fieldset className="extra-questions">
      <legend>{form.title} (v{form.version})</legend>
      {form.questions.map((q) => {
        const v = answers[q.key];
        const picked = Array.isArray(v) ? (v as string[]) : [];
        // A <label> around several checkboxes would tick the first one on any click.
        const Wrapper = q.type === 'multi' ? 'div' : 'label';
        return (
          <Wrapper key={q.key} style={{ display: 'block', marginBottom: 8 }}>
            <span style={{ display: 'block' }}>{pickLabel(q.label, lang)}{q.required ? ' *' : ''}</span>
            {(q.type === 'text' || q.type === 'number') && (
              <input type={q.type} maxLength={500} value={String(v ?? '')}
                onChange={(e) => set(q.key, q.type === 'number' && e.target.value ? Number(e.target.value) : e.target.value)} />
            )}
            {q.type === 'yesno' && (
              <select value={v === undefined ? '' : String(v)}
                onChange={(e) => set(q.key, e.target.value ? e.target.value === 'true' : undefined)}>
                <option value="">-</option><option value="true">{formText('yes', lang)}</option><option value="false">{formText('no', lang)}</option>
              </select>
            )}
            {q.type === 'single' && (
              <select value={String(v ?? '')} onChange={(e) => set(q.key, e.target.value)}>
                <option value="">-</option>
                {q.options?.map((o) => <option key={o.code} value={o.code}>{pickLabel(o.label, lang)}</option>)}
              </select>
            )}
            {q.type === 'multi' && q.options?.map((o) => (
              <label key={o.code} style={{ marginRight: 12 }}>
                <input type="checkbox" checked={picked.includes(o.code)}
                  onChange={(e) => set(q.key, e.target.checked ? [...picked, o.code] : picked.filter((c) => c !== o.code))} /> {pickLabel(o.label, lang)}
              </label>
            ))}
          </Wrapper>
        );
      })}
    </fieldset>
  );
}
