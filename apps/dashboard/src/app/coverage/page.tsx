'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CoverageMap } from '../../components/CoverageMap';
import { ForecastSection } from '../../components/ForecastSection';
import { RedeploymentSection } from '../../components/RedeploymentSection';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type CoverageReport } from '../../lib/api';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';

const TOTALS = [
  'households', 'noVisit', 'nobodyHome', 'partly', 'onlyTriedByDay', 'interviewed', 'refused', 'vacant',
] as const;

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="table-container">
      <table className="dash-table">
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default function CoveragePage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [report, setReport] = useState<CoverageReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setView] = useState<'overview' | 'map' | 'forecast'>('overview');
  // Admin, CG and DC may see the map only: the visit figures and forecast are not theirs to load.
  const canOverview = ['super_admin', 'sda', 'cdc_secretary'].includes(user?.role ?? '');
  const view = canOverview ? chosen : 'map';

  useEffect(() => {
    if (!canOverview) return;
    api.getCoverage().then(setReport).catch(() => setFailed(true));
  }, [canOverview]);

  const canForecast = user?.role === 'super_admin' || user?.role === 'sda';
  type Area = CoverageReport['areas'][number];
  const columns: Column<Area>[] = [
    { key: 'area', label: t('coverage.area'), value: (a) => a.gnName },
    { key: 'households', label: t('coverage.households'), numeric: true, value: (a) => a.households },
    { key: 'revisit', label: t('coverage.toRevisit'), numeric: true, value: (a) => a.toRevisit },
    { key: 'noVisit', label: t('coverage.noVisit'), numeric: true, value: (a) => a.noVisit },
  ];

  return (
    <Shell activePath="/coverage">
      <div className="page dash">
        <PageHeader
          title={t('coverage.title')}
          description={view === 'map' ? t('gis.intro') : <>{t('coverage.intro')}{report?.asOf && <> {t('coverage.as_of')}: {new Date(report.asOf).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</>}</>}
        />
        {failed && view === 'overview' && <p role="alert" className="dash-alert bad">{t('coverage.error')}</p>}

        {canOverview && (
          <div className="dash-tabs" role="group">
            <button type="button" aria-pressed={view === 'overview'} onClick={() => setView('overview')}>{t('coverage.title')}</button>
            <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>{t('gis.title')}</button>
            {canForecast && <button type="button" aria-pressed={view === 'forecast'} onClick={() => setView('forecast')}>{t('dash.forecast')}</button>}
          </div>
        )}

        {view === 'overview' && !report && !failed && <div className="dash-card dash-skeleton" style={{ height: 320 }} aria-label={t('dash.loading')} />}

        {view === 'overview' && report && (
          <>
            <dl className="dash-tiles">
              {TOTALS.map((key) => (
                <div key={key}><dt>{t(`coverage.${key}`)}</dt><dd>{report.totals[key].toLocaleString()}</dd></div>
              ))}
            </dl>

            <div className="dash-duo">
              <section className="dash-card">
                <h2>{t('coverage.rate')}</h2>
                <Table head={[t('coverage.time'), t('coverage.attempts'), t('coverage.answered'), t('coverage.rate')]}>
                  {report.bySlot.map((s) => {
                    const rate = s.attempts ? Math.round((s.answered / s.attempts) * 100) : null;
                    return (
                      <tr key={s.slot}>
                        <td>{t(`coverage.${s.slot}`)}</td>
                        <td>{s.attempts}</td>
                        <td>{s.answered}</td>
                        <td>{rate === null ? '–' : <span className="dash-meter"><i><b style={{ width: `${rate}%` }} /></i>{rate}%</span>}</td>
                      </tr>
                    );
                  })}
                </Table>
              </section>

              {report.missedPeople.length > 0 && (
                <section className="dash-card">
                  <h2>{t('coverage.missed_reason')}</h2>
                  <Table head={[t('coverage.missed_reason'), t('coverage.people')]}>
                    {report.missedPeople.map((m) => (
                      <tr key={m.reason}><td>{t(`coverage.${m.reason}`)}</td><td>{m.people}</td></tr>
                    ))}
                  </Table>
                </section>
              )}
            </div>

            <DataTable
              title={t('coverage.area')}
              rows={report.areas}
              columns={columns}
              rowKey={(a) => a.gnName}
              empty={t('dash.empty')}
              initialSort={{ key: 'revisit', desc: true }}
            />
          </>
        )}

        {user && view === 'map' && <CoverageMap />}

        {view === 'forecast' && canForecast && (
          <>
            <ForecastSection />
            <RedeploymentSection />
          </>
        )}
      </div>
    </Shell>
  );
}
