'use client';

import { useCallback, useEffect, useState } from 'react';
import { Laptop, LogOut, ShieldCheck, Smartphone, Tablet } from 'lucide-react';
import Shell from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';

type DeviceRow = Awaited<ReturnType<typeof api.listSessions>>['sessions'][number];

function DeviceIcon({ kind }: { kind: DeviceRow['deviceKind'] }) {
  if (kind === 'mobile') return <Smartphone size={22} />;
  if (kind === 'tablet') return <Tablet size={22} />;
  return <Laptop size={22} />;
}

/** Account security: signed-in devices and sign-out of other devices. */
export default function SecurityPage() {
  const { t } = useLanguage();
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.listSessions();
      setDevices(res.sessions);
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
          <button className="btn-secondary" onClick={() => void revokeOthers()} disabled={devices.length < 2}>
            <LogOut size={14} /> {t('security.revoke_others')}
          </button>
        </div>

        {error && <div role="alert" style={{ color: 'var(--red-600, #dc2626)' }}>{error}</div>}
        {loading && <p>…</p>}

        {!loading && !error && devices.length === 0 && (
          <p style={{ color: 'var(--slate-500)', fontSize: 14 }}>{t('security.no_devices')}</p>
        )}

        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
          {devices.map((d) => {
            const details = [
              d.os,
              d.browser ?? (d.clientType === 'mobile' ? t('security.type_mobile') : null),
              d.appVersion ? `${t('security.app_version')} ${d.appVersion}` : null,
            ].filter(Boolean);
            return (
              <li
                key={d.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: 12,
                  border: d.current ? '1px solid #34d399' : '1px solid var(--slate-200)',
                  borderRadius: 10,
                  background: 'white',
                }}
              >
                <DeviceIcon kind={d.deviceKind} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.deviceName}
                    {d.current && (
                      <span style={{ marginLeft: 8, fontSize: 11, color: '#047857' }}>{t('security.current')}</span>
                    )}
                  </div>
                  {details.length > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--slate-500)' }}>{details.join(' · ')}</div>
                  )}
                  <div style={{ fontSize: 12, color: 'var(--slate-500)' }}>
                    {d.ipMasked ? `${t('security.ip')}: ${d.ipMasked} · ` : ''}
                    {t('security.signed_in')}: {new Date(d.signedInAt).toLocaleString()}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--slate-500)' }}>
                    {t('security.last_used')}: {new Date(d.lastUsedAt || d.createdAt).toLocaleString()}
                  </div>
                </div>
                {!d.current && (
                  <button className="btn-secondary" onClick={() => void revoke(d.id)}>
                    {t('security.revoke')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Shell>
  );
}
