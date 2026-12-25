'use client';

import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type BackCheckItem, type BackCheckOutcome } from '../../lib/api';

const OUTCOMES: BackCheckOutcome[] = ['confirmed', 'needs_correction', 'not_reached'];

export default function BackChecksPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [status, setStatus] = useState<'open' | 'done'>('open');
  const [items, setItems] = useState<BackCheckItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { outcome?: BackCheckOutcome; note?: string }>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const res = await api.getBackChecks(status);
    setItems(res.items);
  }, [status]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.getBackChecks(status).then(
      (res) => !cancelled && setItems(res.items),
      () => !cancelled && setMessage(t('back_checks.error')),
    );
    return () => {
      cancelled = true;
    };
  }, [user, status, t]);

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
        {(['open', 'done'] as const).map((s) => (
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
      {!items.length && <p>{t('back_checks.empty')}</p>}

      {items.map((item) => {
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
