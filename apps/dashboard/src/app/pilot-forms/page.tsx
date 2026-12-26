'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormResults } from '../../components/FormResults';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { api, type FormQuestion, type FormTarget, type FormVersion } from '../../lib/api';

const blank = { key: '', type: 'yesno', en: '', si: '', ta: '', options: '', required: false };

export default function PilotFormsPage() {
  const { user } = useAuth();
  const canEdit = user?.role === 'super_admin';
  const [forms, setForms] = useState<FormVersion[]>([]);
  const [target, setTarget] = useState<FormTarget>('client');
  const [ds, setDs] = useState<any[]>([]);
  const [gns, setGns] = useState<any[]>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [questions, setQuestions] = useState<FormQuestion[]>([]);
  const [q, setQ] = useState(blank);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setForms(await api.getForms());
  }, []);
  const run = async (action: () => Promise<unknown>) => {
    setError('');
    try { await action(); await load(); } catch (e: any) { setError(e?.message ?? 'Request failed'); }
  };

  useEffect(() => {
    if (!user) return;
    load().catch((e) => setError(e.message));
    api.getDsDivisions().then(setDs).catch(() => { });
  }, [user, load]);

  const addQuestion = () => {
    // Options are typed as "code=Label, code=Label".
    const options = q.options.split(',').map((o) => o.split('=').map((s) => s.trim()))
      .filter(([code]) => code).map(([code, en]) => ({ code, label: { en: en || code } }));
    setQuestions([...questions, {
      key: q.key.trim(), type: q.type as FormQuestion['type'], required: q.required,
      label: { en: q.en, si: q.si, ta: q.ta },
      ...(q.type === 'single' || q.type === 'multi' ? { options } : {}),
    }]);
    setQ(blank);
  };

  return (
    <Shell activePath="/pilot-forms">
      <div className="page page-narrow">
        <header>
          <h1 className="page-title">Pilot forms</h1>
          <p className="page-intro">Try extra questions in a few GN areas, then release them nationally. Published versions never change.</p>
        </header>
        {error && <p role="alert" className="notice notice-error">{error}</p>}

        {canEdit && (
          <section>
            <h2>New version</h2>
            <select value={target} onChange={(e) => setTarget(e.target.value as FormTarget)}>
              <option value="client">Client form</option>
              <option value="household">Household form</option>
            </select>
            <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <ul>{questions.map((x, i) => (
              <li key={i}>{x.key} ({x.type}) {x.label.en}{' '}
                <button onClick={() => setQuestions(questions.filter((_, n) => n !== i))}>Remove</button></li>
            ))}</ul>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <input placeholder="key_name" value={q.key} onChange={(e) => setQ({ ...q, key: e.target.value })} />
              <select value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}>
                {['yesno', 'single', 'multi', 'number', 'text'].map((t) => <option key={t}>{t}</option>)}
              </select>
              <input placeholder="Question (English)" value={q.en} onChange={(e) => setQ({ ...q, en: e.target.value })} />
              <input placeholder="Sinhala" value={q.si} onChange={(e) => setQ({ ...q, si: e.target.value })} />
              <input placeholder="Tamil" value={q.ta} onChange={(e) => setQ({ ...q, ta: e.target.value })} />
              {(q.type === 'single' || q.type === 'multi') && (
                <input placeholder="bus=Bus, bike=Bike" value={q.options} onChange={(e) => setQ({ ...q, options: e.target.value })} />
              )}
              <label><input type="checkbox" checked={q.required} onChange={(e) => setQ({ ...q, required: e.target.checked })} /> Required</label>
              <button onClick={addQuestion} disabled={!q.key || !q.en}>Add question</button>
            </div>
            <button disabled={!title || !questions.length} onClick={() => run(async () => {
              await api.createForm(title, target, questions); setTitle(''); setQuestions([]);
            })}>Save draft</button>
          </section>
        )}

        {canEdit && (
          <section>
            <h2>Pilot areas ({Object.keys(picked).length}/25)</h2>
            <select defaultValue="" onChange={(e) => api.getGnDivisions(e.target.value).then(setGns).catch((x) => setError(x.message))}>
              <option value="" disabled>Choose DS division</option>
              {ds.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
            </select>
            <div style={{ maxHeight: 200, overflow: 'auto' }}>
              {gns.map((g) => (
                <label key={g.id} style={{ display: 'block' }}>
                  <input type="checkbox" checked={g.id in picked} onChange={(e) => {
                    const next = { ...picked };
                    if (e.target.checked) next[g.id] = `${g.gnNumber} ${g.gnName}`; else delete next[g.id];
                    setPicked(next);
                  }} /> {g.gnNumber} {g.gnName}
                </label>
              ))}
            </div>
            <p>{Object.values(picked).join(', ')}</p>
          </section>
        )}

        <section className="table-container">
          <table className="data-table">
            <thead><tr><th>Version</th><th>Title</th><th>Status</th><th>Questions</th><th /></tr></thead>
            <tbody>{forms.map((f) => (
              <tr key={f.id}>
                <td>v{f.version}</td><td>{f.title} ({f.target})</td>
                <td>{f.status}{f.status === 'pilot' && ` (${f.pilotGnIds.length} areas)`}</td>
                <td>{f.questions.map((x) => x.key).join(', ')}</td>
                <td>{canEdit && (<>
                  <button onClick={() => { setTitle(f.title); setTarget(f.target); setQuestions(f.questions); }}>Copy</button>
                  {f.status === 'draft' && (
                    <button disabled={!Object.keys(picked).length} onClick={() => run(() => api.pilotForm(f.id, Object.keys(picked)))}>Start pilot</button>
                  )}
                  {f.status === 'pilot' && (<>
                    <button onClick={() => run(() => api.releaseForm(f.id))}>Release nationally</button>
                    <button onClick={() => run(() => api.stopForm(f.id))}>Stop pilot</button>
                  </>)}
                </>)}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>

        <FormResults />
      </div>
    </Shell>
  );
}
