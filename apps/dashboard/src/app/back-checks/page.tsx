'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, ApiError, type BackCheckItem, type BackCheckOutcome, type ReviewQueueItem, type BackCheckReport, RETURN_REASONS, type ReturnReason, type ReturnReasonReport } from '../../lib/api';
import PageHeader from '../../components/PageHeader';

const OUTCOMES: BackCheckOutcome[] = ['confirmed', 'needs_correction', 'not_reached'];

const percent = (x: number) => `${Math.round(x * 100)}%`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' });

export default function BackChecksPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [status, setStatus] = useState<'risk' | 'open' | 'done'>('risk');
  const [items, setItems] = useState<BackCheckItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { outcome?: BackCheckOutcome; returnReason?: ReturnReason; note?: string }>>({});
  const [queue, setQueue] = useState<{ items: ReviewQueueItem[]; total: number; truncated: boolean }>({
    items: [],
    total: 0,
    truncated: false,
  });
  const [report, setReport] = useState<BackCheckReport>({ rounds: [], overall: null });
  const [returns, setReturns] = useState<ReturnReasonReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setReport(await api.getBackCheckRounds());
    setReturns(await api.getReturnReasons());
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
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      setMessage(
        t(
          code === 'BACK_CHECK_NO_NEW_RECORDS'
            ? 'back_checks.no_new_records'
            : code === 'BACK_CHECK_ALREADY_DONE'
              ? 'back_checks.already_done'
              : 'back_checks.error',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell activePath="/back-checks">
      <div className="page">
        <PageHeader title={t('back_checks.title')} description={t('back_checks.intro')} />

        <div className="lay lay-side">
          <div className="lay-rail">
            <div className="row">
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

            <p role="status" className="notice">{message}</p>

            {report.rounds.length > 0 && (
              <section className="section-card">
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
                <div className="table-container">
                  <table className="data-table">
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
            {returns && (returns.total > 0 || returns.unrecorded > 0) && (
              <section className="section-card">
                <strong>{t('back_checks.return_title')}</strong>
                <p>{t('back_checks.return_help')}</p>
                {returns.unrecorded > 0 && (
                  <p>
                    {t('back_checks.return_unrecorded')}: {returns.unrecorded}
                  </p>
                )}
                {returns.total > 0 && (
                  <div className="table-container">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {['return_reason', 'return_count', 'return_share', 'return_previous', 'return_fix'].map((key) => (
                            <th key={key}>{t(`back_checks.${key}`)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {returns.reasons.map((r) => (
                          <tr key={r.reason}>
                            <td>{t(`back_checks.${r.reason}`)}</td>
                            <td>{r.count}</td>
                            <td>{percent(r.share)}</td>
                            <td>{r.previous}</td>
                            <td>
                              <strong>{t(`back_checks.fix_${r.fix}`)}</strong>: {t(`back_checks.action_${r.reason}`)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

          </div>
          <div className="lay-main">
            {status === 'risk' && (
              <>
                <p>
                  {t('back_checks.risk_help')} ({queue.items.length}/{queue.total})
                </p>
                {queue.truncated && <p>{t('back_checks.truncated')}</p>}
                {!queue.items.length && <p className="empty-state">{t('back_checks.empty')}</p>}
                {queue.items.map((item, index) => (
                  <article key={item.id} className="section-card">
                    <strong>
                      {index + 1}. {item.client.name} ({item.client.age}) · {t('back_checks.score')} {item.score}
                    </strong>
                    <div>
                      {item.client.household.houseNo} · {item.client.household.houseLeaderName}
                      {item.client.household.address ? ` · ${item.client.household.address}` : ''}
                    </div>
                    <ul style={{ paddingLeft: 20, fontSize: 14 }}>
                      {item.reasons.map((r) => (
                        <li key={r.key}>
                          {t(`back_checks.${r.key}`)} (+{r.points})
                        </li>
                      ))}
                    </ul>
                    <div className="row">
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

            {status !== 'risk' && !items.length && <p className="empty-state">{t('back_checks.empty')}</p>}

            {status !== 'risk' && items.map((item) => {
              const { client } = item;
              const draft = drafts[item.id] ?? {};
              const update = (next: typeof draft) =>
                setDrafts((d) => ({ ...d, [item.id]: { ...d[item.id], ...next } }));
              return (
                <article key={item.id} className="section-card">
                  <strong>
                    {client.name} ({client.age})
                  </strong>
                  <div>
                    {client.household.houseNo} · {client.household.houseLeaderName}
                    {client.household.address ? ` · ${client.household.address}` : ''}
                    {client.phoneRaw ? ` · ${client.phoneRaw}` : ''}
                  </div>
                  <div className="row">
                    {item.reasons.filter((r) => r !== 'random').map((r) => (
                      <span key={r} className="badge badge-neutral">
                        {t(`back_checks.${r}`)}
                      </span>
                    ))}
                  </div>
                  {item.outcome ? (
                    <div>
                      {t(`back_checks.${item.outcome}`)}
                      {item.returnReason ? ` (${t(`back_checks.${item.returnReason}`)})` : ''}
                      {item.note ? `: ${item.note}` : ''}
                    </div>
                  ) : (
                    <div className="row">
                      {OUTCOMES.map((o) => (
                        <label key={o} className="check chip">
                          <input
                            type="radio"
                            name={item.id}
                            checked={draft.outcome === o}
                            onChange={() => update({ outcome: o })}
                          />{' '}
                          {t(`back_checks.${o}`)}
                        </label>
                      ))}
                      {draft.outcome === 'needs_correction' && (
                        <select
                          className="select-field"
                          aria-label={t('back_checks.return_reason')}
                          value={draft.returnReason ?? ''}
                          onChange={(e) => update({ returnReason: (e.target.value || undefined) as ReturnReason | undefined })}
                        >
                          <option value="">{t('back_checks.return_choose')}</option>
                          {RETURN_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {t(`back_checks.${r}`)}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        className="input-field grow"
                        maxLength={500}
                        aria-label={t('back_checks.note')}
                        placeholder={t('back_checks.note')}
                        value={draft.note ?? ''}
                        onChange={(e) => update({ note: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy || !draft.outcome || (draft.outcome === 'needs_correction' && !draft.returnReason)}
                        onClick={() =>
                          run(async () => {
                            await api.completeBackCheck(
                              item.id,
                              draft.outcome!,
                              draft.note,
                              draft.outcome === 'needs_correction' ? draft.returnReason : undefined,
                            );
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
          </div>
        </div>
      </div>
    </Shell>
  );
}
