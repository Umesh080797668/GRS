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
    try {
      await api.revokeSession(id);
      await load();
    } catch (err: any) {
      setError(err?.messageKey ? t(err.messageKey) : err?.message || String(err));
    }
  };

  const revokeOthers = async () => {
    try {
      await api.revokeOtherSessions();
      await load();
    } catch (err: any) {
      setError(err?.messageKey ? t(err.messageKey) : err?.message || String(err));
    }
  };

  return (
    <Shell>
      <div className="page dash">
        <PageHeader title={t('security.title')} description={t('security.intro')}>
          <button type="button" className="btn-secondary" onClick={() => void revokeOthers()} disabled={devices.length < 2}>
            <LogOut size={14} /> {t('security.revoke_others')}
          </button>
        </PageHeader>

        {error && <div role="alert" className="dash-alert bad">{error}</div>}
        {loading && <div className="dash-card dash-skeleton" style={{ height: 220 }} aria-label={t('dash.loading')} />}

        {!loading && !error && (
          <section className="dash-card">
            <h2>{t('security.devices')} <span className="dash-count">{devices.length}</span></h2>
            {devices.length === 0 && <p className="dash-empty">{t('security.no_devices')}</p>}
            <ul className="dash-list">
              {devices.map((d) => {
                const details = [
                  d.os,
                  d.browser ?? (d.clientType === 'mobile' ? t('security.type_mobile') : null),
                  d.appVersion ? `${t('security.app_version')} ${d.appVersion}` : null,
                ].filter(Boolean);
                return (
                  <li key={d.id}>
                    <DeviceIcon kind={d.deviceKind} />
                    <div className="dash-main">
                      <strong>{d.deviceName}</strong> {d.current && <span className="dash-pill ok">{t('security.current')}</span>}
                      {details.length > 0 && <span className="dash-sub">{details.join(' · ')}</span>}
                      <span className="dash-sub">
                        {d.ipMasked ? `${t('security.ip')}: ${d.ipMasked} · ` : ''}
                        {t('security.signed_in')}: {new Date(d.signedInAt).toLocaleString()}
                      </span>
                      <span className="dash-sub">{t('security.last_used')}: {new Date(d.lastUsedAt || d.createdAt).toLocaleString()}</span>
                    </div>
                    {!d.current && (
                      <button type="button" className="btn-secondary" onClick={() => void revoke(d.id)}>{t('security.revoke')}</button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </Shell>
  );
}
