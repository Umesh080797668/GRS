'use client';

import { useCallback, useEffect, useState } from 'react';
import { Laptop, LogOut, Smartphone, Tablet } from 'lucide-react';
import Shell from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import PageHeader from '../../components/PageHeader';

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
      <div className="page page-narrow">
        <PageHeader title={t('security.title')} description={t('security.intro')} />

        <div className="lay lay-side">
          <div className="lay-rail">
            <div className="row row-between">
              <h2 className="section-title">{t('security.devices')}</h2>
              <button className="btn-secondary" onClick={() => void revokeOthers()} disabled={devices.length < 2}>
                <LogOut size={14} /> {t('security.revoke_others')}
              </button>
            </div>

          </div>
          <div className="lay-main">
            {error && <div role="alert" className="notice notice-error">{error}</div>}
            {loading && <p>…</p>}

            {!loading && !error && devices.length === 0 && (
              <p className="empty-state">{t('security.no_devices')}</p>
            )}

            <ul style={{ listStyle: 'none', display: 'grid', gap: 8 }}>
              {devices.map((d) => {
                const details = [
                  d.os,
                  d.browser ?? (d.clientType === 'mobile' ? t('security.type_mobile') : null),
                  d.appVersion ? `${t('security.app_version')} ${d.appVersion}` : null,
                ].filter(Boolean);
                return (
                  <li key={d.id} className={d.current ? 'device-card is-current' : 'device-card'}>
                    <DeviceIcon kind={d.deviceKind} />
                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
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
        </div>
      </div>
    </Shell>
  );
}
