'use client';

import { useFeatures } from '../lib/features';
import { useEffect, useState } from 'react';
import { api, type FormResult } from '../lib/api';
import { useLanguage } from '../context/LanguageContext';
import { formText } from '../lib/formText';

/** Quotes a CSV cell and stops spreadsheet formulas. */
const cell = (v: unknown) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

export function FormResults() {
  const { lang } = useLanguage();
  const features = useFeatures();
  const [rows, setRows] = useState<FormResult[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getFormResults(lang).then(setRows).catch((e) => setError(e.message));
  }, [lang]);

  const download = async () => {
    try {
      const data = await api.exportFormAnswers(lang);
      const keys = ['target', 'recordId', 'version', 'key', 'question', 'answer'];
      const csv = [keys, ...data.map((r) => keys.map((k) => r[k]))].map((r) => r.map(cell).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv' }));
      a.download = 'extra-question-answers.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <section className="dash-card dash-stack dash-scroll">
      <h2>{formText('answersTitle', lang)}</h2>
      {error && <p role="alert" className="dash-alert bad">{error}</p>}
      {features.export && <button type="button" className="btn-secondary" onClick={download}>{formText('download', lang)}</button>}
      <table className="dash-table">
        <thead><tr>{(['form', 'question', 'version', 'answer', 'count'] as const).map((k) => <th key={k}>{formText(k, lang)}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={`${r.target}-${r.version}-${r.key}-${r.value}`}>
            <td>{formText(r.target, lang)}</td><td>{r.question}</td><td>v{r.version}</td><td>{r.value}</td><td>{r.count}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
