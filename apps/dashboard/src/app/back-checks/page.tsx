'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type BackCheckItem, type BackCheckOutcome, type ReviewQueueItem } from '../../lib/api';

const OUTCOMES: BackCheckOutcome[] = ['confirmed', 'needs_correction', 'not_reached'];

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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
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
              const { selected } = await api.selectBackChecks(10, 14);
              return `${t('back_checks.selected')}: ${selected}`;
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
              {item.reasons.map((r) => (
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
