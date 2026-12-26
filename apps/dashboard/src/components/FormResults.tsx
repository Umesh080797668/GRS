'use client';

import { useEffect, useState } from 'react';
import { api, type FormResult } from '../lib/api';

/** Quotes a CSV cell and stops spreadsheet formulas. */
const cell = (v: unknown) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

export function FormResults() {
  const [rows, setRows] = useState<FormResult[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getFormResults().then(setRows).catch((e) => setError(e.message));
  }, []);

  const download = async () => {
    try {
      const data = await api.exportFormAnswers();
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
    <section className="table-container">
      <h2>Extra question answers</h2>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
      <button onClick={download}>Download all answers (CSV)</button>
      <table className="data-table">
        <thead><tr><th>Form</th><th>Question</th><th>Version</th><th>Answer</th><th>Count</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={`${r.target}-${r.version}-${r.key}-${r.value}`}>
            <td>{r.target}</td><td>{r.key}</td><td>v{r.version}</td><td>{r.value}</td><td>{r.count}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
