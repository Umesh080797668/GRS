'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type BackCheckItem, type BackCheckOutcome, type ReviewQueueItem, type BackCheckReport } from '../../lib/api';

const OUTCOMES: BackCheckOutcome[] = ['confirmed', 'needs_correction', 'not_reached'];

const percent = (x: number) => `${Math.round(x * 100)}%`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' });

export default function BackChecksPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [status, setStatus] = useState<'risk' | 'open' | 'done'>('risk');
  const [items, setItems] = useState<BackCheckItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { outcome?: BackCheckOutcome; note?: string }>>({});
  const [queue, setQueue] = useState<{ items: ReviewQueueItem[]; total: number; truncated: boolean }>({
    items: [],
    total: 0,
    truncated: false,
  });
  const [report, setReport] = useState<BackCheckReport>({ rounds: [], overall: null });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setReport(await api.getBackCheckRounds());
    if (status === 'risk') setQueue(await api.getReviewQueue());
    else setItems((await api.getBackChecks(status)).items);
  }, [status]);

  useEffect(() => {
    if (!user) return;
    load().catch(() => setMessage(t('back_checks.error')));
  }, [user, load, t]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage('');
    try {
      setMessage(await action());
      await load();
    } catch {
      setMessage(t('back_checks.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell activePath="/back-checks">
      <h1>{t('back_checks.title')}</h1>
      <p style={{ maxWidth: '68ch', margin: '8px 0 16px' }}>{t('back_checks.intro')}</p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await api.startBackCheckRound();
              return `${t('back_checks.selected')}: ${r.random + r.risk}`;
            })
          }
        >
          {t('back_checks.select')}
        </button>
        {(['risk', 'open', 'done'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={status === s ? 'btn-secondary' : 'btn-ghost'}
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
          >
            {t(`back_checks.${s}`)}
          </button>
        ))}
      </div>

      <p role="status">{message}</p>

      {report.rounds.length > 0 && (
        <section className="card" style={{ marginBottom: 16, padding: 16 }}>
          <strong>{t('back_checks.accuracy')}</strong>
          {report.overall ? (
            <p>
              {percent(report.overall.accuracy)} ({percent(report.overall.interval[0])}–
              {percent(report.overall.interval[1])})
              {report.overall.pending > 0 ? ` · ${t('back_checks.provisional')}` : ''}
            </p>
          ) : (
            <p>{t('back_checks.no_estimate')}</p>
          )}
          <p>{t('back_checks.accuracy_help')}</p>
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  {['period', 'records', 'estimate', 'range', 'random_checks', 'not_reached', 'removed', 'risk_found'].map(
                    (key) => (
                      <th key={key}>{t(`back_checks.${key}`)}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {report.rounds.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {day(r.periodStart)} – {day(r.periodEnd)}
                    </td>
                    <td>{r.population}</td>
                    <td>{r.random.accuracy === null ? '—' : percent(r.random.accuracy)}</td>
                    <td>
                      {r.random.interval ? `${percent(r.random.interval[0])}–${percent(r.random.interval[1])}` : '—'}
                    </td>
                    <td>
                      {r.random.sampled - r.random.pending}/{r.random.sampled}
                    </td>
                    <td>{r.random.notReached}</td>
                    <td>{r.random.removed}</td>
                    <td>
                      {r.risk.needsCorrection}/{r.risk.checked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {status === 'risk' && (
        <>
          <p>
            {t('back_checks.risk_help')} ({queue.items.length}/{queue.total})
          </p>
          {queue.truncated && <p>{t('back_checks.truncated')}</p>}
          {!queue.items.length && <p>{t('back_checks.empty')}</p>}
          {queue.items.map((item, index) => (
            <article key={item.id} className="card" style={{ marginBottom: 12, padding: 16 }}>
              <strong>
                {index + 1}. {item.client.name} ({item.client.age}) · {t('back_checks.score')} {item.score}
              </strong>
              <div>
                {item.client.household.houseNo} · {item.client.household.houseLeaderName}
                {item.client.household.address ? ` · ${item.client.household.address}` : ''}
              </div>
              <ul style={{ margin: '8px 0', paddingLeft: 20 }}>
                {item.reasons.map((r) => (
                  <li key={r.key}>
                    {t(`back_checks.${r.key}`)} (+{r.points})
                  </li>
                ))}
              </ul>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {(['back_check', 'no_action'] as const).map((action) => (
                  <button
                    key={action}
                    type="button"
                    className={action === 'back_check' ? 'btn-secondary' : 'btn-ghost'}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api.reviewRecord(item.id, action);
                        return '';
                      })
                    }
                  >
                    {t(`back_checks.${action}`)}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </>
      )}

      {status !== 'risk' && !items.length && <p>{t('back_checks.empty')}</p>}

      {status !== 'risk' && items.map((item) => {
        const { client } = item;
        const draft = drafts[item.id] ?? {};
        const update = (next: typeof draft) =>
          setDrafts((d) => ({ ...d, [item.id]: { ...d[item.id], ...next } }));
        return (
          <article key={item.id} className="card" style={{ marginBottom: 12, padding: 16 }}>
            <strong>
              {client.name} ({client.age})
            </strong>
            <div>
              {client.household.houseNo} · {client.household.houseLeaderName}
              {client.household.address ? ` · ${client.household.address}` : ''}
              {client.phoneRaw ? ` · ${client.phoneRaw}` : ''}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
              {item.reasons.filter((r) => r !== 'random').map((r) => (
                <span key={r} className="badge badge-neutral">
                  {t(`back_checks.${r}`)}
                </span>
              ))}
            </div>
            {item.outcome ? (
              <div>
                {t(`back_checks.${item.outcome}`)}
                {item.note ? `: ${item.note}` : ''}
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {OUTCOMES.map((o) => (
                  <label key={o}>
                    <input
                      type="radio"
                      name={item.id}
                      checked={draft.outcome === o}
                      onChange={() => update({ outcome: o })}
                    />{' '}
                    {t(`back_checks.${o}`)}
                  </label>
                ))}
                <input
                  className="input-field"
                  maxLength={500}
                  aria-label={t('back_checks.note')}
                  placeholder={t('back_checks.note')}
                  value={draft.note ?? ''}
                  onChange={(e) => update({ note: e.target.value })}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy || !draft.outcome}
                  onClick={() =>
                    run(async () => {
                      await api.completeBackCheck(item.id, draft.outcome!, draft.note);
                      return '';
                    })
                  }
                >
                  {t('back_checks.save')}
                </button>
              </div>
            )}
          </article>
        );
      })}
    </Shell>
  );
}
