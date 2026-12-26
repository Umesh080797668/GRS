'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ForecastSection } from '../../components/ForecastSection';
import { RedeploymentSection } from '../../components/RedeploymentSection';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type CoverageReport } from '../../lib/api';

const TOTALS = [
  'households', 'noVisit', 'nobodyHome', 'partly', 'onlyTriedByDay', 'interviewed', 'refused', 'vacant',
] as const;

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <section>
      <div className="table-container">
        <table className="data-table">
          <thead>
            <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}

export default function CoveragePage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [report, setReport] = useState<CoverageReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    api.getCoverage().then(setReport).catch(() => setFailed(true));
  }, [user]);

  return (
    <Shell activePath="/coverage">
      <div className="page page-narrow">
        <header>
          <h1 className="page-title">{t('coverage.title')}</h1>
          <p className="page-intro">{t('coverage.intro')}</p>
        </header>
        {failed && <p role="alert" className="notice notice-error">{t('coverage.error')}</p>}

        {report && (
          <>
            {report.asOf && (
              <p className="page-intro">
                {t('coverage.as_of')}: {new Date(report.asOf).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}
              </p>
            )}

            <Table head={[t('coverage.status'), t('coverage.houses')]}>
              {TOTALS.map((key) => (
                <tr key={key}>
                  <td>{t(`coverage.${key}`)}</td>
                  <td>{report.totals[key]}</td>
                </tr>
              ))}
            </Table>

            <Table head={[t('coverage.time'), t('coverage.attempts'), t('coverage.answered'), t('coverage.rate')]}>
              {report.bySlot.map((s) => (
                <tr key={s.slot}>
                  <td>{t(`coverage.${s.slot}`)}</td>
                  <td>{s.attempts}</td>
                  <td>{s.answered}</td>
                  <td>{s.attempts ? `${Math.round((s.answered / s.attempts) * 100)}%` : '–'}</td>
                </tr>
              ))}
            </Table>

            {report.missedPeople.length > 0 && (
              <Table head={[t('coverage.missed_reason'), t('coverage.people')]}>
                {report.missedPeople.map((m) => (
                  <tr key={m.reason}>
                    <td>{t(`coverage.${m.reason}`)}</td>
                    <td>{m.people}</td>
                  </tr>
                ))}
              </Table>
            )}

            <Table head={[t('coverage.area'), t('coverage.households'), t('coverage.toRevisit'), t('coverage.noVisit')]}>
              {report.areas.map((a) => (
                <tr key={a.gnName}>
                  <td>{a.gnName}</td>
                  <td>{a.households}</td>
                  <td>{a.toRevisit}</td>
                  <td>{a.noVisit}</td>
                </tr>
              ))}
            </Table>
          </>
        )}

        {(user?.role === 'super_admin' || user?.role === 'sda') && (
          <>
            <ForecastSection />
            <RedeploymentSection />
          </>
        )}
      </div>
    </Shell>
  );
}
