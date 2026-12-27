'use client';

import { useCallback, useEffect, useState } from 'react';
import { FormResults } from '../../components/FormResults';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { api, type FormQuestion, type FormTarget, type FormVersion } from '../../lib/api';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';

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

  const columns: Column<FormVersion>[] = [
    { key: 'version', label: 'Version', numeric: true, value: (f) => f.version, render: (f) => `v${f.version}` },
    { key: 'title', label: 'Title', value: (f) => f.title, render: (f) => <><strong>{f.title}</strong><span className="dash-sub">{TARGETS[f.target]}</span></> },
    { key: 'status', label: 'Status', value: (f) => f.status, render: (f) => <span className={`dash-pill${f.status === 'pilot' ? ' warn' : f.status === 'national' ? ' ok' : ''}`}>{f.status}{f.status === 'pilot' && ` (${f.pilotGnIds.length} areas)`}</span> },
    { key: 'questions', label: 'Questions', value: (f) => f.questions.map((x) => x.key).join(', ') },
    {
      key: 'actions', label: 'Actions', value: () => '', render: (f) => canEdit && (
        <div className="dash-actions">
          <button type="button" className="btn-secondary" onClick={() => { setTitle(f.title); setTarget(f.target); setQuestions(f.questions); }}>Copy</button>
          {f.status === 'draft' && (
            <button type="button" className="btn-primary" disabled={!Object.keys(picked).length || f.target.startsWith('sda_') !== target.startsWith('sda_')}
              title="Choose the same kind of form above, then its pilot areas" onClick={() => run(() => api.pilotForm(f.id, Object.keys(picked)))}>Start pilot</button>
          )}
          {f.status === 'pilot' && (<>
            <button type="button" className="btn-primary" onClick={() => run(() => api.releaseForm(f.id))}>Release nationally</button>
            <button type="button" className="btn-secondary" onClick={() => run(() => api.stopForm(f.id))}>Stop pilot</button>
          </>)}
        </div>
      ),
    },
  ];

  const pick = (id: string, label: string) => (
    <label key={id} className="check">
      <input type="checkbox" checked={id in picked} onChange={(e) => {
        const next = { ...picked };
        if (e.target.checked) next[id] = label; else delete next[id];
        setPicked(next);
      }} /> {label}
    </label>
  );

  return (
    <Shell activePath="/pilot-forms">
      <div className="page dash">
        <PageHeader title="Pilot forms" description="Try extra questions in a few GN areas, then release them nationally. Published versions never change." />
        {error && <p role="alert" className="dash-alert bad">{error}</p>}

        {canEdit && (
          <section className="dash-card dash-stack">
            <h2>New version</h2>
            <div className="dash-form">
              <label className="dash-field">Form
                <select value={target} onChange={(e) => {
                  const next = e.target.value as FormTarget;
                  // Household/client pilots use GN areas, SDA pilots use DS divisions.
                  if (next.startsWith('sda_') !== target.startsWith('sda_')) setPicked({});
                  setTarget(next);
                }}>
                  {Object.entries(TARGETS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="dash-field">Title
                <input value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </div>
            {questions.length > 0 && (
              <ul className="dash-list">{questions.map((x, i) => (
                <li key={i}>
                  <span className="dash-main">{x.label.en}<span className="dash-sub">{x.key} · {x.type}</span></span>
                  <button type="button" className="btn-secondary" onClick={() => setQuestions(questions.filter((_, n) => n !== i))}>Remove</button>
                </li>
              ))}</ul>
            )}
            <div className="dash-form">
              <label className="dash-field">Key
                <input placeholder="key_name" value={q.key} onChange={(e) => setQ({ ...q, key: e.target.value })} />
              </label>
              <label className="dash-field">Type
                <select value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}>
                  {['yesno', 'single', 'multi', 'number', 'text'].map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <label className="dash-field">Question (English)
                <input value={q.en} onChange={(e) => setQ({ ...q, en: e.target.value })} />
              </label>
              <label className="dash-field">Sinhala
                <input value={q.si} onChange={(e) => setQ({ ...q, si: e.target.value })} />
              </label>
              <label className="dash-field">Tamil
                <input value={q.ta} onChange={(e) => setQ({ ...q, ta: e.target.value })} />
              </label>
              {(q.type === 'single' || q.type === 'multi') && (
                <label className="dash-field wide">Options
                  <input placeholder="bus=Bus|බස්|பேருந்து, bike=…" value={q.options} onChange={(e) => setQ({ ...q, options: e.target.value })} />
                </label>
              )}
            </div>
            <div className="dash-toolbar">
              <label className="check"><input type="checkbox" checked={q.required} onChange={(e) => setQ({ ...q, required: e.target.checked })} /> Required</label>
              <div className="dash-actions">
                <button type="button" className="btn-secondary" onClick={addQuestion} disabled={!q.key || !q.en.trim() || !q.si.trim() || !q.ta.trim()
                  || ((q.type === 'single' || q.type === 'multi') && parseOptions(q.options).some((o) => !o.label.en || !o.label.si || !o.label.ta))}>Add question</button>
                <button type="button" className="btn-primary" disabled={!title || !questions.length} onClick={() => run(async () => {
                  await api.createForm(title, target, questions); setTitle(''); setQuestions([]);
                })}>Save draft</button>
              </div>
            </div>
          </section>
        )}

        {canEdit && (
          <section className="dash-card dash-stack">
            <h2>Pilot areas <span className="dash-count">{Object.keys(picked).length}/25</span></h2>
            {target.startsWith('sda_') ? (
              <>
                <p className="dash-note">DS divisions that will try this SDA form.</p>
                <div className="dash-picks">{ds.map((d) => pick(d.id, d.nameEn))}</div>
              </>
            ) : (<>
              <label className="dash-field">DS division
                <select defaultValue="" onChange={(e) => api.getGnDivisions(e.target.value).then(setGns).catch((x) => setError(x.message))}>
                  <option value="" disabled>Choose DS division</option>
                  {ds.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
                </select>
              </label>
              <div className="dash-picks">{gns.map((g) => pick(g.id, `${g.gnNumber} ${g.gnName}`))}</div>
            </>)}
            {Object.keys(picked).length > 0 && <p className="dash-note">{Object.values(picked).join(', ')}</p>}
          </section>
        )}

        <DataTable title="Versions" rows={forms} columns={columns} rowKey={(f) => f.id} empty="No versions yet." />

        <FormResults />
      </div>
    </Shell>
  );
}
