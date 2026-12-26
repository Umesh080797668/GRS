'use client';

import { useEffect, useState } from 'react';
import { api, type FormAnswers, type FormTarget, type FormVersion } from '../lib/api';

interface Props {
  target: FormTarget;
  gnId?: string;
  /** Set when editing an existing record, to load its saved answers. */
  recordId?: string;
  value: FormAnswers | null;
  onChange: (value: FormAnswers | null) => void;
}

/** The pilot or national extra questions of one form. */
export function ExtraQuestions({ target, gnId, recordId, value, onChange }: Props) {
  const [form, setForm] = useState<FormVersion | null>(null);

  const emit = (f: FormVersion, answers: Record<string, unknown>) =>
    onChange({
      formVersionId: f.id,
      answers,
      missing: f.questions.filter((q) => q.required && answers[q.key] === undefined).map((q) => q.label.en),
    });

  useEffect(() => {
    let stale = false;
    (async () => {
      const saved = recordId ? (await api.getFormAnswers(target, recordId)).saved : null;
      let next = saved?.form ?? null;
      if (!next) {
        const live = (await api.getActiveForms()).versions.filter((v) => v.target === target);
        next = live.find((v) => v.status === 'pilot' && v.pilotGnIds.includes(gnId ?? ''))
          ?? live.find((v) => v.status === 'national') ?? null;
      }
      if (stale) return;
      setForm(next);
      if (!next) return onChange(null);
      // Keep answers already typed for this version (for example from a loaded draft).
      emit(next, saved?.answers ?? (value?.formVersionId === next.id ? value.answers : {}));
    })().catch(() => !stale && setForm(null));
    return () => { stale = true; };
  }, [target, gnId, recordId]);

  if (!form) return null;
  // After a submit the parent clears the value, which also clears these inputs.
  const answers = value?.formVersionId === form.id ? value.answers : {};
  const set = (key: string, v: unknown) => {
    const next = { ...answers, [key]: v };
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete next[key];
    emit(form, next);
  };

  return (
    <fieldset>
      <legend>{form.title} (v{form.version})</legend>
      {form.questions.map((q) => {
        const v = answers[q.key];
        const picked = Array.isArray(v) ? (v as string[]) : [];
        return (
          <label key={q.key} style={{ display: 'block', marginBottom: 8 }}>
            <span style={{ display: 'block' }}>{q.label.en}{q.required ? ' *' : ''}</span>
            {(q.type === 'text' || q.type === 'number') && (
              <input type={q.type} maxLength={500} value={String(v ?? '')}
                onChange={(e) => set(q.key, q.type === 'number' && e.target.value ? Number(e.target.value) : e.target.value)} />
            )}
            {q.type === 'yesno' && (
              <select value={v === undefined ? '' : String(v)}
                onChange={(e) => set(q.key, e.target.value ? e.target.value === 'true' : undefined)}>
                <option value="">-</option><option value="true">Yes</option><option value="false">No</option>
              </select>
            )}
            {q.type === 'single' && (
              <select value={String(v ?? '')} onChange={(e) => set(q.key, e.target.value)}>
                <option value="">-</option>
                {q.options?.map((o) => <option key={o.code} value={o.code}>{o.label.en}</option>)}
              </select>
            )}
            {q.type === 'multi' && q.options?.map((o) => (
              <span key={o.code} style={{ marginRight: 12 }}>
                <input type="checkbox" checked={picked.includes(o.code)}
                  onChange={(e) => set(q.key, e.target.checked ? [...picked, o.code] : picked.filter((c) => c !== o.code))} /> {o.label.en}
              </span>
            ))}
          </label>
        );
      })}
    </fieldset>
  );
}
