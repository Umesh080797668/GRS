'use client';

import { useCallback, useEffect, useState } from 'react';
import { Laptop, LogOut, ShieldCheck, Smartphone } from 'lucide-react';
import Shell from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';

type SessionRow = Awaited<ReturnType<typeof api.listSessions>>['sessions'][number];

/** Account security: signed-in devices and sign-out of other devices. */
export default function SecurityPage() {
  const { t } = useLanguage();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSessions((await api.listSessions()).sessions);
    } catch (err: any) {
      setError(err?.messageKey ? t(err.messageKey) : err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (id: string) => {
    await api.revokeSession(id);
    await load();
  };

  const revokeOthers = async () => {
    await api.revokeOtherSessions();
    await load();
  };

  return (
    <Shell>
      <div style={{ maxWidth: 760 }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 22 }}>
          <ShieldCheck size={22} /> {t('security.title')}
        </h1>
        <p style={{ color: 'var(--slate-500)', fontSize: 14 }}>{t('security.intro')}</p>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '16px 0 8px' }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>{t('security.devices')}</h2>
          <button className="btn-secondary" onClick={() => void revokeOthers()} disabled={sessions.length < 2}>
            <LogOut size={14} /> {t('security.revoke_others')}
          </button>
        </div>

        {error && <div role="alert" style={{ color: 'var(--red-600, #dc2626)' }}>{error}</div>}
        {loading && <p>…</p>}

        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
          {sessions.map((s) => (
            <li
              key={s.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: 12,
                border: '1px solid var(--slate-200)',
                borderRadius: 10,
                background: 'white',
              }}
            >
              {s.clientType === 'mobile' ? <Smartphone size={20} /> : <Laptop size={20} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {s.userAgent || s.clientType || '—'}
                  {s.current && (
                    <span style={{ marginLeft: 8, fontSize: 11, color: '#047857' }}>{t('security.current')}</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--slate-500)' }}>
                  {s.ipMasked ? `${s.ipMasked} · ` : ''}
                  {t('security.last_used')}: {new Date(s.lastUsedAt || s.createdAt).toLocaleString()}
                </div>
              </div>
              {!s.current && (
                <button className="btn-secondary" onClick={() => void revoke(s.id)}>
                  {t('security.revoke')}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Shell>
  );
}
