'use client';

import { useDialogs } from './Dialogs';
import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api, type ForecastPlan } from '../lib/api';

const COLOURS: Partial<Record<ForecastPlan['areas'][number]['status'], string>> = {
  overdue: '#dc2626',
  at_risk: '#dc2626',
  watch: '#d97706',
  on_track: '#16a34a',
  done: '#16a34a',
};

const HEADINGS = ['area', 'status', 'deadline', 'finish', 'left', 'per_day', 'agents', 'action'] as const;

export function ForecastSection() {
  const { t } = useLanguage();
  const { confirm: askConfirm } = useDialogs();
  const [plan, setPlan] = useState<ForecastPlan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gnId, setGnId] = useState('');
  const [deadline, setDeadline] = useState('');

  const load = useCallback(
    () => api.getForecast().then(setPlan).catch(() => setError('forecast.error')),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const save = async (value: string | null) => {
    if (!plan) return;
    const ids = gnId ? [gnId] : plan.areas.map((a) => a.gnId);
    if (!gnId) {
      const message = value
        ? `Set the deadline ${value} for all ${ids.length} areas?`
        : `Clear the deadline for all ${ids.length} areas?`;
      if (!(await askConfirm({ message, danger: true }))) return;
    }
    // The API takes at most 1,000 areas in one request.
    void run(async () => {
      for (let i = 0; i < ids.length; i += 1000) {
        await api.setTargets(ids.slice(i, i + 1000), value);
      }
    }, 'forecast.save_error');
  };

  const move = async (m: ForecastPlan['moves'][number]) => {
    if (!(await askConfirm({ message: `${t('forecast.confirm')}: ${m.agentName} → ${m.toArea}` }))) return;
    // Same note as the weekly plan, so nobody is moved twice in one week.
    void run(
      () => api.assignAccount(m.agentId, { teamId: m.toTeamId, note: 'Weekly redeployment' }),
      'redeploy.move_error',
    );
  };

  return (
    <section className="section-card">
      <h2 className="section-title">{t('forecast.title')}</h2>
      <p className="page-intro">{t('forecast.intro')}</p>
      {error && <p role="alert" className="notice notice-error">{t(error)}</p>}

      {plan && plan.areas.length === 0 && <p>{t('forecast.empty')}</p>}

      {plan && plan.areas.length > 0 && (
        <>
          <div className="row row-end">
            <label className="field" style={{ flex: '1 1 12rem', maxWidth: '18rem' }}>
              {t('forecast.area')}
              <select className="select-field" value={gnId} onChange={(e) => setGnId(e.target.value)}>
                <option value="">{t('forecast.scope_all')} ({plan.areas.length})</option>
                {plan.areas.map((a) => (
                  <option key={a.gnId} value={a.gnId}>{a.gnName}</option>
                ))}
              </select>
            </label>
            <label className="field" style={{ flex: '1 1 12rem', maxWidth: '18rem' }}>
              {t('forecast.deadline')}
              <input className="input-field" type="date" value={deadline} min={plan.today} onChange={(e) => setDeadline(e.target.value)} />
            </label>
            <button type="button" className="btn-primary" disabled={busy || !deadline} onClick={() => save(deadline)}>
              {t('forecast.save')}
            </button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => save(null)}>
              {t('forecast.clear')}
            </button>
          </div>

          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>{HEADINGS.map((h) => <th key={h}>{t(`forecast.${h}`)}</th>)}</tr>
              </thead>
              <tbody>
                {plan.areas.map((a) => {
                  const movingIn = a.extraAgents - a.newStaff;
                  return (
                    <tr key={a.gnId}>
                      <td>{a.gnName}</td>
                      <td style={{ color: COLOURS[a.status], fontWeight: 600 }}>{t(`forecast.${a.status}`)}</td>
                      <td>{a.deadline ?? '–'}</td>
                      <td>{a.finishDate ?? '–'}</td>
                      <td>{a.remaining}</td>
                      <td>{a.perDay || '–'}</td>
                      <td>{a.agents}</td>
                      <td>
                        {a.extraAgents > 0 && <div>{t('forecast.add')}: {a.extraAgents}</div>}
                        {movingIn > 0 && <div>{t('forecast.move_in')}: {movingIn}</div>}
                        {a.newStaff > 0 && <div>{t('forecast.new_staff')}: {a.newStaff}</div>}
                        {a.idleAgents > 0 && <div>{t('forecast.idle')}: {a.idleAgents}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {plan.moves.length > 0 && (
            <>
              <h3 className="section-sub">{t('forecast.moves')}</h3>
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      {['agent', 'from', 'to', 'team'].map((h) => <th key={h}>{t(`redeploy.${h}`)}</th>)}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {plan.moves.map((m) => (
                      <tr key={m.agentId}>
                        <td>{m.agentName}</td>
                        <td>{m.fromArea}</td>
                        <td>{m.toArea}</td>
                        <td>{m.toTeamNo}</td>
                        <td>
                          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => move(m)}>
                            {t('redeploy.move')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
