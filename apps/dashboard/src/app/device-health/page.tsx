'use client';

import { useEffect, useState } from 'react';
import Shell from '../../components/Shell';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';
import { useLanguage } from '../../context/LanguageContext';
import { api, type DeviceHealthReport, type DeviceProblem } from '../../lib/api';

const PROBLEMS: DeviceProblem[] = ['silent', 'stuck', 'outdated'];
type Device = DeviceHealthReport['devices'][number];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' }) : '—');

/** Which staff phones need support. The API limits the list to the signed-in officer's area. */
export default function DeviceHealthPage() {
  const { t } = useLanguage();
  const [problem, setProblem] = useState<DeviceProblem | undefined>();
  const [report, setReport] = useState<DeviceHealthReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api.getDeviceHealth(problem)
      .then((r) => { if (current) setReport(r); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [problem]);

  const columns: Column<Device>[] = [
    { key: 'account', label: t('health.account'), value: (d) => `${d.user_code} ${d.full_name}`, render: (d) => <><strong>{d.user_code}</strong> · {d.full_name} · {t(`role.${d.role}`)}</> },
    {
      key: 'status', label: t('health.status'), value: (d) => d.problems.length,
      render: (d) => d.problems.length
        ? d.problems.map((p) => <span key={p} className="dash-pill">{t(`health.${p}`)}</span>)
        : <span className="dash-pill ok">{t('health.ok')}</span>,
    },
    { key: 'version', label: t('health.version'), value: (d) => d.app_version ?? '—' },
    { key: 'seen', label: t('health.last_seen'), value: (d) => d.last_seen_at, render: (d) => when(d.last_seen_at) },
    { key: 'sync', label: t('health.last_sync'), value: (d) => d.last_sync_at ?? '', render: (d) => when(d.last_sync_at) },
    { key: 'queue', label: t('health.queue'), numeric: true, value: (d) => d.queue_count ?? '—' },
    { key: 'storage', label: t('health.storage'), numeric: true, value: (d) => d.free_storage_mb ?? '—' },
    { key: 'battery', label: t('health.battery'), numeric: true, value: (d) => d.battery_percent ?? '—' },
    { key: 'error', label: t('health.error'), value: (d) => d.last_error_code ?? '—' },
  ];

  return (
    <Shell activePath="/device-health">
      <div className="page dash">
        <PageHeader title={t('health.title')} description={t('health.intro')} />
        {failed && <p role="alert" className="dash-alert bad">{t('health.load_error')}</p>}
        {!report && !failed && <div className="dash-card dash-skeleton" style={{ height: 320 }} aria-label={t('dash.loading')} />}
        {report && (
          <>
            <dl className="dash-tiles">
              {(['total', ...PROBLEMS] as const).map((key) => (
                <div key={key}><dt>{t(`health.${key}`)}</dt><dd>{report.summary[key].toLocaleString()}</dd></div>
              ))}
            </dl>
            <div className="dash-tabs" role="group">
              {[undefined, ...PROBLEMS].map((p) => (
                <button key={p ?? 'all'} type="button" aria-pressed={problem === p} onClick={() => { setFailed(false); setProblem(p); }}>{t(`health.${p ?? 'all'}`)}</button>
              ))}
            </div>
            {report.truncated && <p className="dash-note">{t('health.truncated')}</p>}
            <DataTable
              title={t('health.total')}
              rows={report.devices}
              columns={columns}
              rowKey={(d) => `${d.user_code}:${d.install_id}`}
              empty={t('health.empty')}
            />
          </>
        )}
      </div>
    </Shell>
  );
}
