'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormResults } from '../../components/FormResults';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { api, type FormQuestion, type FormTarget, type FormVersion } from '../../lib/api';
import PageHeader from '../../components/PageHeader';

const TARGETS: Record<FormTarget, string> = {
  client: 'Client form', household: 'Household form', sda_profile: 'SDA: Pethikada', sda_school: 'SDA: Pethikada school',
  sda_institute: 'SDA: Pethikada vocational institute', sda_plan: 'SDA: Programme plan', sda_activity: 'SDA: Activities',
  sda_upcoming: 'SDA: Upcoming programmes',
};

const blank = { key: '', type: 'yesno', en: '', si: '', ta: '', options: '', required: false };

/** Options are typed as "code=English|Sinhala|Tamil, code=...". */
const parseOptions = (text: string) => text.split(',').map((o) => o.split('=').map((s) => s.trim()))
  .filter(([code]) => code)
  .map(([code, labels = '']) => {
    const [en = '', si = '', ta = ''] = labels.split('|').map((s) => s.trim());
    return { code, label: { en, si, ta } };
  });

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
    const options = parseOptions(q.options);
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
        <PageHeader title="Pilot forms" description="Try extra questions in a few GN areas, then release them nationally. Published versions never change." />
        {error && <p role="alert" className="notice notice-error">{error}</p>}

        <div className="lay lay-side">
          <div className="lay-rail">
            {canEdit && (
              <section>
                <h2>New version</h2>
                <select value={target} onChange={(e) => {
                  const next = e.target.value as FormTarget;
                  // Household/client pilots use GN areas, SDA pilots use DS divisions.
                  if (next.startsWith('sda_') !== target.startsWith('sda_')) setPicked({});
                  setTarget(next);
                }}>
                  {Object.entries(TARGETS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
                <ul>{questions.map((x, i) => (
                  <li key={i}>{x.key} ({x.type}) {x.label.en}{' '}
                    <button onClick={() => setQuestions(questions.filter((_, n) => n !== i))}>Remove</button></li>
                ))}</ul>
                <div className="question-builder">
                  <input placeholder="key_name" value={q.key} onChange={(e) => setQ({ ...q, key: e.target.value })} />
                  <select value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}>
                    {['yesno', 'single', 'multi', 'number', 'text'].map((t) => <option key={t}>{t}</option>)}
                  </select>
                  <input placeholder="Question (English)" value={q.en} onChange={(e) => setQ({ ...q, en: e.target.value })} />
                  <input placeholder="Sinhala" value={q.si} onChange={(e) => setQ({ ...q, si: e.target.value })} />
                  <input placeholder="Tamil" value={q.ta} onChange={(e) => setQ({ ...q, ta: e.target.value })} />
                  {(q.type === 'single' || q.type === 'multi') && (
                    <input placeholder="bus=Bus|බස්|பேருந்து, bike=…" className="wide" value={q.options} onChange={(e) => setQ({ ...q, options: e.target.value })} />
                  )}
                  <label className="check"><input type="checkbox" checked={q.required} onChange={(e) => setQ({ ...q, required: e.target.checked })} /> Required</label>
                  <button onClick={addQuestion} disabled={!q.key || !q.en.trim() || !q.si.trim() || !q.ta.trim()
                    || ((q.type === 'single' || q.type === 'multi') && parseOptions(q.options).some((o) => !o.label.en || !o.label.si || !o.label.ta))}>Add question</button>
                </div>
                <button disabled={!title || !questions.length} onClick={() => run(async () => {
                  await api.createForm(title, target, questions); setTitle(''); setQuestions([]);
                })}>Save draft</button>
              </section>
            )}

            {canEdit && (
              <section>
                <h2>Pilot areas ({Object.keys(picked).length}/25)</h2>
                {target.startsWith('sda_') ? (
                  <>
                    <p>DS divisions that will try this SDA form.</p>
                    <div style={{ maxHeight: 200, overflow: 'auto' }}>
                      {ds.map((d) => (
                        <label key={d.id} style={{ display: 'block' }}>
                          <input type="checkbox" checked={d.id in picked} onChange={(e) => {
                            const next = { ...picked };
                            if (e.target.checked) next[d.id] = d.nameEn; else delete next[d.id];
                            setPicked(next);
                          }} /> {d.nameEn}
                        </label>
                      ))}
                    </div>
                  </>
                ) : (<>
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
                </>)}
                <p>{Object.values(picked).join(', ')}</p>
              </section>
            )}

          </div>
          <div className="lay-main">
            <section className="table-container">
              <table className="data-table">
                <thead><tr><th>Version</th><th>Title</th><th>Status</th><th>Questions</th><th /></tr></thead>
                <tbody>{forms.map((f) => (
                  <tr key={f.id}>
                    <td>v{f.version}</td><td>{f.title} ({TARGETS[f.target]})</td>
                    <td>{f.status}{f.status === 'pilot' && ` (${f.pilotGnIds.length} areas)`}</td>
                    <td>{f.questions.map((x) => x.key).join(', ')}</td>
                    <td>{canEdit && (<>
                      <button onClick={() => { setTitle(f.title); setTarget(f.target); setQuestions(f.questions); }}>Copy</button>
                      {f.status === 'draft' && (
                        <button disabled={!Object.keys(picked).length || f.target.startsWith('sda_') !== target.startsWith('sda_')}
                          title="Choose the same kind of form above, then its pilot areas" onClick={() => run(() => api.pilotForm(f.id, Object.keys(picked)))}>Start pilot</button>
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
        </div>
      </div>
    </Shell>
  );
}
