'use client';

import { useDialogs } from './Dialogs';
import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api, type RedeploymentPlan } from '../lib/api';
import { GnMap } from './GnMap';

const COLOURS = { lagging: '#dc2626', on_track: '#d97706', nearly_done: '#16a34a' } as const;

export function RedeploymentSection() {
  const { t } = useLanguage();
  const { confirm: askConfirm } = useDialogs();
  const [plan, setPlan] = useState<RedeploymentPlan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => api.getRedeployment().then(setPlan).catch(() => setError('redeploy.error')),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const move = async (m: RedeploymentPlan['moves'][number]) => {
    if (!plan || !(await askConfirm({ message: `${t('redeploy.confirm')}: ${m.agentName} → ${m.toArea}` }))) return;
    setBusy(true);
    setError('');
    try {
      await api.assignAccount(m.agentId, { teamId: m.toTeamId, note: plan.note });
      await load();
    } catch {
      setError('redeploy.move_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section-card">
      <h2 className="section-title">{t('redeploy.title')}</h2>
      <p className="page-intro">{t('redeploy.intro')}</p>
      {error && <p role="alert" className="notice notice-error">{t(error)}</p>}

      {plan && (
        <>
          <GnMap areas={plan.areas} colours={COLOURS} />
          <ul style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(11rem, 1fr))', gap: '0.5rem', listStyle: 'none', padding: 0 }}>
            {plan.areas.map((a) => (
              <li key={a.gnId} style={{ border: '1px solid', borderColor: COLOURS[a.status], borderLeftWidth: 6, borderRadius: 8, padding: '0.75rem' }}>
                <strong>{a.gnName}</strong>
                <div>{t(`redeploy.${a.status}`)}: {a.donePercent}% {t('redeploy.done')}</div>
                <div>{a.remaining} {t('redeploy.left')}</div>
                <div>{a.agents} {t('redeploy.agents')}</div>
              </li>
            ))}
          </ul>

          {plan.moves.length === 0 ? (
            <p>{t('redeploy.none')}</p>
          ) : (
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
                        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void move(m)}>
                          {t('redeploy.move')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
