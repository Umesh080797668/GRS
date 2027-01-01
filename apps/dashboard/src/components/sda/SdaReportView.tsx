'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Download, Loader2, Printer, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { TRANSLATIONS } from '../../lib/translations';
import { buildSdaSheets } from '../../lib/sda-report-export';
import { Lang, SdaReport, dsLabel, entryPlaceText } from '../../lib/sda';
import { BarChart, DonutChart, HBarChart } from './charts';

interface Props {
  lang: Lang;
  /** Super admin scope filters (ignored by the server for SDA accounts). */
  districtId?: string;
  dsId?: string;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function Kpi({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="report-print-kpi-card" style={{ border: '1px solid var(--border-default)', borderRadius: 8, padding: '8px 12px', background: 'var(--bg-subtle)' }}>
      <div style={{ fontSize: 11, color: '#475569' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: '#0f172a' }}>{value}</div>
    </div>
  );
}

export default function SdaReportView({ lang, districtId, dsId }: Props) {
  const tr = useCallback((k: string) => TRANSLATIONS[lang]?.[k] ?? TRANSLATIONS.en[k] ?? k, [lang]);
  const [year, setYear] = useState(new Date().getFullYear());
  // What is typed in the year box; `year` only changes once it is a complete, valid year.
  const [yearText, setYearText] = useState(String(year));
  const [month, setMonth] = useState<number | ''>('');
  const [report, setReport] = useState<SdaReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Only the latest request may update the screen.
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const next = await api.getSdaReport({ year, month: month || undefined, districtId, dsId });
      if (request === requestRef.current) setReport(next);
    } catch (err: any) {
      if (request !== requestRef.current) return;
      setReport(null);
      setError(err?.message || 'Failed to load report');
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [year, month, districtId, dsId]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthNames = useMemo(() => MONTHS.map((m) => tr(`sda.m.${m}`)), [tr]);
  const byCode = useMemo(
    () => Object.fromEntries((report?.programmes.items ?? []).map((p) => [p.code, p])),
    [report],
  );
  const dsById = useMemo(
    () => Object.fromEntries((report?.scope.dsDivisions ?? []).map((d) => [d.id, d])),
    [report],
  );
  const multiDs = (report?.scope.dsDivisions.length ?? 0) > 1;
  const ds = (id: string) => dsLabel(dsById[id], lang);
  const progName = (code: string) => {
    const p = byCode[code];
    return p ? `${p.code}. ${lang === 'si' ? p.nameSi : p.nameEn}` : code;
  };
  const placeLabels = { dsOffice: tr('sda.entry.ds_office'), districtSecretariat: tr('sda.entry.district_secretariat') };

  const downloadExcel = async () => {
    if (!report) return;
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    for (const sheet of buildSdaSheets(report, tr, lang)) {
      const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
      XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
    }
    XLSX.writeFile(wb, `sda-report-${report.period.year}${report.period.month ? `-${String(report.period.month).padStart(2, '0')}` : ''}.xlsx`);
  };

  const th: React.CSSProperties = { textAlign: 'left', whiteSpace: 'nowrap' };
  const h2: React.CSSProperties = { fontSize: 16, fontWeight: 700, margin: '22px 0 10px', paddingBottom: 6, borderBottom: '2px solid #004d40', color: '#0f172a' };
  const h3: React.CSSProperties = { fontSize: 13, fontWeight: 700, margin: '16px 0 6px', color: '#0f172a' };
  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, margin: '10px 0' };
  const tableWrap: React.CSSProperties = { overflowX: 'auto' };

  const labeled = (keys: string[], values: Record<string, number>, prefix: string) =>
    keys.map((k) => ({ label: tr(`${prefix}.${k}`), value: values[k] ?? 0 }));

  const renderEntryTable = (rows: SdaReport['activities']['rows'], upcoming: boolean) => (
    <div style={tableWrap}>
      <table className="data-table report-print-table" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={th}>{tr('sda.serial_no')}</th>
            {multiDs && <th style={th}>{tr('sda.ds_division')}</th>}
            <th style={th}>{tr('sda.date')}</th>
            <th style={th}>{tr('sda.entry.programme')}</th>
            <th style={th}>{upcoming ? tr('sda.entry.target_beneficiaries') : tr('sda.entry.beneficiaries')}</th>
            <th style={th}>{tr('sda.entry.place')}</th>
            {upcoming && <th style={th}>{tr('sda.up.status')}</th>}
            <th style={th}>{tr('sda.entry.remarks')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e, i) => (
            <tr key={e.id}>
              <td>{i + 1}</td>
              {multiDs && <td>{ds(e.dsId)}</td>}
              <td>{e.entryDate}</td>
              <td>{progName(e.programmeCode)}{e.activityText ? ` — ${e.activityText}` : ''}</td>
              <td>{e.beneficiariesCount ?? '—'}</td>
              <td>{entryPlaceText(e, byCode[e.programmeCode], placeLabels) || '—'}</td>
              {upcoming && (
                <td>
                  {e.status === 'cancelled' ? `${tr('sda.up.cancelled')}: ${e.cancellationReason ?? ''}` : tr('sda.up.planned')}
                </td>
              )}
              <td>{e.remarks || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const r = report;
  const p = r?.pethikada;
  const planProgs = r?.programmes.items.filter((x) => x.inPlan) ?? [];
  const empty = (
    <p className="text-muted" style={{ fontSize: 13 }}>{tr('sda.rep.no_data')}</p>
  );

  return (
    <div lang={lang}>
      {/* Controls */}
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', marginBottom: 14 }}>
        <div>
          <label className="form-label" htmlFor="sda-rep-year">{tr('sda.year')}</label>
          <input id="sda-rep-year" type="number" min={2020} max={2100} className="input-field" style={{ width: 100 }} value={yearText} onChange={(e) => { const text = e.target.value; setYearText(text); const y = Number(text); if (text.length === 4 && y >= 2020 && y <= 2100) setYear(y); }} onBlur={() => setYearText(String(year))} />
        </div>
        <div>
          <label className="form-label" htmlFor="sda-rep-month">{tr('sda.month')}</label>
          <select id="sda-rep-month" className="select-field" value={month} onChange={(e) => setMonth(e.target.value ? Number(e.target.value) : '')}>
            <option value="">{tr('sda.rep.all_months')}</option>
            {MONTHS.map((m) => <option key={m} value={m}>{tr(`sda.m.${m}`)}</option>)}
          </select>
        </div>
        <button type="button" className="btn-secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={14} /> {tr('sda.rep.refresh')}</button>
        <button type="button" className="btn-secondary" onClick={() => window.print()} disabled={!r}><Printer size={14} /> {tr('sda.rep.print')}</button>
        <button type="button" className="btn-primary" onClick={() => void downloadExcel()} disabled={!r}><Download size={14} /> {tr('sda.rep.excel')}</button>
      </div>

      {loading && <div style={{ padding: 24, textAlign: 'center' }}><Loader2 size={22} className="spin" /></div>}
      {error && (
        <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--danger-text)', background: 'var(--danger-bg)', padding: 12, borderRadius: 6, fontSize: 13 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {r && p && !loading && (
        <div>
          {/* Header */}
          <div style={{ borderBottom: '2px solid #004d40', paddingBottom: 10, marginBottom: 12 }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#0f172a' }}>{tr('sda.rep.title')}</div>
            <div style={{ fontSize: 12, color: '#475569', marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: '2px 18px' }}>
              <span>{tr('sda.rep.period')}: <strong>{r.period.year}{r.period.month ? ` / ${tr(`sda.m.${r.period.month}`)}` : ''}</strong></span>
              <span>
                {tr('sda.rep.scope')}:{' '}
                <strong>
                  {r.scope.level === 'national'
                    ? tr('sda.rep.national')
                    : r.scope.dsDivisions.length <= 3
                      ? r.scope.dsDivisions.map((d) => dsLabel(d, lang)).join(', ')
                      : `${r.scope.districtName ?? ''} (${r.scope.dsDivisions.length})`}
                </strong>
              </span>
              <span>{tr('sda.rep.generated')}: {new Date(r.generatedAt).toLocaleString(lang === 'si' ? 'si-LK' : lang === 'ta' ? 'ta-LK' : 'en-GB', { timeZone: 'Asia/Colombo' })}</span>
            </div>
          </div>

          {/* KPIs */}
          <div className="report-print-kpi-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            <Kpi label={tr('sda.rep.kpi_schools')} value={p.schools.total} />
            <Kpi label={tr('sda.rep.kpi_students')} value={p.schools.totalStudents} />
            <Kpi label={tr('sda.rep.kpi_institutes')} value={p.institutes.total} />
            <Kpi label={tr('sda.pk.sec_population')} value={p.population.total} />
            <Kpi label={tr('sda.rep.kpi_planned_programmes')} value={r.plan.totals.programmes} />
            <Kpi label={tr('sda.rep.kpi_activities')} value={r.activities.total} />
            <Kpi label={tr('sda.rep.kpi_beneficiaries')} value={r.activities.beneficiaries} />
            <Kpi label={tr('sda.rep.kpi_upcoming')} value={r.upcoming.planned} />
            <Kpi label={tr('sda.rep.kpi_cancelled')} value={`${r.upcoming.cancelled} (${r.upcoming.cancellationRate}%)`} />
          </div>

          {/* 1. Sampath Pethikada */}
          <h2 style={h2}>{tr('sda.rep.sec_pethikada')}</h2>
          {multiDs && (
            <p style={{ fontSize: 12, color: '#475569' }}>
              {tr('sda.rep.coverage')}: <strong>{p.coverage.withProfile} / {p.coverage.dsTotal}</strong>
            </p>
          )}
          <div style={grid}>
            <DonutChart title={tr('sda.rep.ch_school_type')} items={labeled(['government', 'private', 'semi_government'], p.schools.byType, 'sda.type')} />
            <HBarChart title={tr('sda.rep.ch_school_medium')} items={labeled(['sinhala', 'tamil', 'english', 'sinhala_tamil', 'tamil_english', 'sinhala_english', 'trilingual'], p.schools.byMedium, 'sda.medium')} />
            <HBarChart title={tr('sda.rep.ch_streams')} items={labeled(['art', 'mathematics', 'bio_science', 'commerce', 'et', 'bst', 'vocational'], p.schools.alStreams, 'sda.stream')} color="#2563eb" />
            <BarChart title={tr('sda.rep.ch_students')} labels={['9', '10', '11', '12', '13'].map((g) => `${tr('sda.pk.grade')} ${g}`)} series={[{ name: tr('sda.rep.kpi_students'), values: ['9', '10', '11', '12', '13'].map((g) => p.schools.studentsByGrade[g] ?? 0) }]} />
            <DonutChart title={tr('sda.rep.ch_inst_type')} items={labeled(['government', 'private', 'semi_government', 'ngo'], p.institutes.byType, 'sda.type')} />
            <DonutChart title={tr('sda.rep.ch_courses')} items={[{ label: tr('sda.pk.nvq'), value: p.institutes.courses.nvq }, { label: tr('sda.pk.non_nvq'), value: p.institutes.courses.nonNvq }]} />
            <BarChart title={tr('sda.rep.ch_industries')} labels={[tr('sda.pk.ind_lt50'), tr('sda.pk.ind_50_100'), tr('sda.pk.ind_100_500'), tr('sda.pk.ind_gt500')].map((x) => x.replace(/^3\.\d\s*/, ''))} series={[{ name: tr('sda.pk.ind_count_hint'), values: [p.industries.lt50, p.industries.b50100, p.industries.b100500, p.industries.gt500], color: '#d97706' }]} />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 24px', fontSize: 12, margin: '6px 0' }}>
            <span>{tr('sda.pk.up_to_ol')}: <strong>{p.schools.upToOl}</strong></span>
            <span>{tr('sda.pk.up_to_al')}: <strong>{p.schools.upToAl}</strong></span>
            <span>{tr('sda.rep.kpi_courses')}: <strong>{p.institutes.courses.total}</strong></span>
            <span>{tr('sda.pk.dropouts')}: <strong>{p.institutes.dropoutsTotal}</strong></span>
            <span>{tr('sda.pk.ind_none')}: <strong>{p.industries.divisionsWithNoIndustries}</strong></span>
            <span>{tr('sda.pk.no_institute')}: <strong>{p.coverage.noVocationalInstitute}</strong></span>
            <span>{tr('sda.pk.sec_gn')}: <strong>{p.gnDivisions.declared}</strong> ({tr('sda.pk.system_gn_count')}: {p.gnDivisions.inSystem})</span>
          </div>

          <h3 style={h3}>{tr('sda.rep.ds_info')}</h3>
          {p.profileRows.length === 0 ? empty : (
            <div style={tableWrap}>
              <table className="data-table report-print-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={th}>{tr('sda.ds_division')}</th><th style={th}>{tr('sda.pk.date_of_update')}</th>
                    <th style={th}>{tr('sda.pk.ind_lt50')}</th><th style={th}>{tr('sda.pk.ind_50_100')}</th><th style={th}>{tr('sda.pk.ind_100_500')}</th><th style={th}>{tr('sda.pk.ind_gt500')}</th><th style={th}>{tr('sda.pk.ind_none')}</th>
                    <th style={th}>{tr('sda.pk.no_institute')}</th><th style={th}>{tr('sda.pk.sec_population')}</th><th style={th}>{tr('sda.pk.sec_gn')}</th><th style={th}>{tr('sda.pk.sec_self')}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.profileRows.map((row) => (
                    <tr key={row.dsId}>
                      <td>{ds(row.dsId)}</td><td>{row.dataUpdatedOn ?? '—'}</td>
                      <td>{row.industriesLt50 ?? '—'}</td><td>{row.industries50100 ?? '—'}</td><td>{row.industries100500 ?? '—'}</td><td>{row.industriesGt500 ?? '—'}</td>
                      <td>{row.noIndustries ? tr('sda.yes') : tr('sda.no')}</td><td>{row.noVocationalInstitute ? tr('sda.yes') : tr('sda.no')}</td>
                      <td>{row.totalPopulation ?? '—'}</td><td>{row.gnDivisionCount ?? '—'}</td>
                      <td>{p.selfEmployment.find((x) => x.dsId === row.dsId)?.text ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 style={h3}>{tr('sda.rep.school_list')}</h3>
          {p.schoolRows.length === 0 ? empty : (
            <div style={tableWrap}>
              <table className="data-table report-print-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    {multiDs && <th style={th}>{tr('sda.ds_division')}</th>}
                    <th style={th}>{tr('sda.pk.school_name')}</th><th style={th}>{tr('sda.pk.school_type')}</th><th style={th}>{tr('sda.pk.medium')}</th>
                    <th style={th}>{tr('sda.pk.up_to_ol')}</th><th style={th}>{tr('sda.pk.up_to_al')}</th><th style={th}>{tr('sda.pk.al_streams')}</th>
                    {[9, 10, 11, 12, 13].map((g) => <th key={g} style={th}>{tr('sda.pk.grade')} {g}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {p.schoolRows.map((s: any) => (
                    <tr key={s.id}>
                      {multiDs && <td>{ds(s.dsId)}</td>}
                      <td>{s.name}</td><td>{tr(`sda.type.${s.schoolType}`)}</td><td>{tr(`sda.medium.${s.medium}`)}</td>
                      <td>{s.upToOl ? tr('sda.yes') : tr('sda.no')}</td><td>{s.upToAl ? tr('sda.yes') : tr('sda.no')}</td>
                      <td>
                        {(s.alStreams || []).map((x: string) => tr(`sda.stream.${x}`)).join(', ') || '—'}
                        {s.alArtSubjects ? ` · ${tr('sda.pk.art_subjects')}: ${s.alArtSubjects}` : ''}
                        {s.alVocationalSubjects ? ` · ${tr('sda.pk.vocational_subjects')}: ${s.alVocationalSubjects}` : ''}
                      </td>
                      <td>{s.studentsGrade9 ?? '—'}</td><td>{s.studentsGrade10 ?? '—'}</td><td>{s.studentsGrade11 ?? '—'}</td><td>{s.studentsGrade12 ?? '—'}</td><td>{s.studentsGrade13 ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 style={h3}>{tr('sda.rep.institute_list')}</h3>
          {p.instituteRows.length === 0 ? empty : (
            <div style={tableWrap}>
              <table className="data-table report-print-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    {multiDs && <th style={th}>{tr('sda.ds_division')}</th>}
                    <th style={th}>{tr('sda.pk.institute_name')}</th><th style={th}>{tr('sda.pk.school_type')}</th><th style={th}>{tr('sda.pk.tvec_reg_no')}</th>
                    <th style={th}>{tr('sda.pk.medium')}</th><th style={th}>{tr('sda.pk.dropouts')}</th><th style={th}>{tr('sda.pk.courses')}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.instituteRows.map((i: any) => (
                    <tr key={i.id}>
                      {multiDs && <td>{ds(i.dsId)}</td>}
                      <td>{i.name}</td><td>{tr(`sda.type.${i.instituteType}`)}</td><td>{i.tvecRegNo || '—'}</td>
                      <td>{tr(`sda.medium.${i.medium}`)}</td><td>{i.dropoutsLastYear ?? '—'}</td>
                      <td>
                        {(i.courses || []).length === 0 ? '—' : (i.courses as any[]).map((c, n) => (
                          <div key={n}>
                            {c.name} · {c.qualification === 'nvq' ? tr('sda.pk.nvq') : tr('sda.pk.non_nvq')} · {tr(`sda.medium.${c.language}`)}
                            {c.duration ? ` · ${c.duration}` : ''}{c.startDate ? ` · ${c.startDate} → ${c.endDate || '…'}` : ''}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {p.truncated && <p style={{ fontSize: 12, color: 'var(--warning-text)' }}>{tr('sda.rep.truncated')}</p>}

          {/* 2. Plan */}
          <h2 style={h2}>{tr('sda.rep.sec_plan')}</h2>
          <div style={grid}>
            <BarChart title={tr('sda.rep.ch_plan_month')} labels={monthNames} series={[
              { name: tr('sda.plan.programmes'), values: r.plan.byMonth.map((m) => m.programmes) },
              { name: tr('sda.plan.beneficiaries'), values: r.plan.byMonth.map((m) => m.beneficiaries) },
            ]} />
            <HBarChart title={tr('sda.rep.ch_plan_programme')} items={planProgs.map((x) => ({ label: progName(x.code), value: r.plan.byProgramme[x.code]?.programmes ?? 0 }))} />
          </div>
          <div style={tableWrap}>
            <table className="data-table report-print-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={th} rowSpan={2}>{tr('sda.plan.programme')}</th>
                  {MONTHS.map((m) => <th key={m} style={{ textAlign: 'center' }} colSpan={2}>{tr(`sda.m.${m}`)}</th>)}
                  <th style={{ textAlign: 'center' }} colSpan={2}>{tr('sda.total')}</th>
                </tr>
                <tr>
                  {[...MONTHS, 13].map((m) => (
                    <React.Fragment key={m}>
                      <th style={{ fontSize: 9 }}>{tr('sda.plan.programmes')}</th>
                      <th style={{ fontSize: 9 }}>{tr('sda.plan.beneficiaries')}</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {planProgs.map((x) => (
                  <tr key={x.code}>
                    <td>{progName(x.code)}</td>
                    {MONTHS.map((m) => {
                      const c = r.plan.matrix[x.code]?.[m];
                      return (
                        <React.Fragment key={m}>
                          <td>{c?.programmes || ''}</td>
                          <td>{x.hasTarget ? c?.beneficiaries || '' : '—'}</td>
                        </React.Fragment>
                      );
                    })}
                    <td><strong>{r.plan.byProgramme[x.code]?.programmes ?? 0}</strong></td>
                    <td><strong>{x.hasTarget ? r.plan.byProgramme[x.code]?.beneficiaries ?? 0 : '—'}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 3. Activities */}
          <h2 style={h2}>{tr('sda.rep.sec_activities')}</h2>
          <div style={grid}>
            <BarChart title={tr('sda.rep.ch_act_month')} labels={monthNames} series={[{ name: tr('sda.rep.kpi_activities'), values: r.activities.byMonth.map((m) => m.count), color: '#0f766e' }]} />
            <BarChart title={tr('sda.rep.ch_act_benef_month')} labels={monthNames} series={[{ name: tr('sda.rep.kpi_beneficiaries'), values: r.activities.byMonth.map((m) => m.beneficiaries), color: '#2563eb' }]} />
            <HBarChart title={tr('sda.rep.ch_act_programme')} items={r.programmes.items.filter((x) => !['11', '12', '13', '14'].includes(x.code)).map((x) => ({ label: progName(x.code), value: r.activities.byProgramme[x.code]?.count ?? 0 }))} />
            <HBarChart title={tr('sda.rep.ch_leave')} color="#be185d" items={['11', '12', '13', '14'].map((c) => ({ label: progName(c), value: r.activities.leaveDays[c] ?? 0 }))} />
          </div>
          <h3 style={h3}>{tr('sda.rep.activity_list')}</h3>
          {r.activities.rows.length === 0 ? empty : renderEntryTable(r.activities.rows, false)}
          {r.activities.truncated && <p style={{ fontSize: 12, color: 'var(--warning-text)' }}>{tr('sda.rep.truncated')}</p>}

          {/* 4. Upcoming */}
          <h2 style={h2}>{tr('sda.rep.sec_upcoming')}</h2>
          <div style={grid}>
            <BarChart title={tr('sda.rep.ch_up_month')} labels={monthNames} series={[
              { name: tr('sda.up.planned'), values: r.upcoming.byMonth.map((m) => m.planned), color: '#0f766e' },
              { name: tr('sda.up.cancelled'), values: r.upcoming.byMonth.map((m) => m.cancelled), color: '#dc2626' },
            ]} />
            <DonutChart title={tr('sda.rep.ch_up_status')} items={[{ label: tr('sda.up.planned'), value: r.upcoming.planned }, { label: tr('sda.up.cancelled'), value: r.upcoming.cancelled }]} />
          </div>
          <h3 style={h3}>{tr('sda.rep.cancellations')}</h3>
          {r.upcoming.cancellations.length === 0 ? empty : (
            <div style={tableWrap}>
              <table className="data-table report-print-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    {multiDs && <th style={th}>{tr('sda.ds_division')}</th>}
                    <th style={th}>{tr('sda.date')}</th><th style={th}>{tr('sda.entry.programme')}</th><th style={th}>{tr('sda.up.cancel_reason')}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.upcoming.cancellations.map((e) => (
                    <tr key={e.id}>
                      {multiDs && <td>{ds(e.dsId)}</td>}
                      <td>{e.entryDate}</td><td>{progName(e.programmeCode)}{e.activityText ? ` — ${e.activityText}` : ''}</td><td>{e.cancellationReason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3 style={h3}>{tr('sda.rep.upcoming_list')}</h3>
          {r.upcoming.rows.length === 0 ? empty : renderEntryTable(r.upcoming.rows, true)}
          {r.upcoming.truncated && <p style={{ fontSize: 12, color: 'var(--warning-text)' }}>{tr('sda.rep.truncated')}</p>}

          {/* 5. Plan vs actual */}
          <h2 style={h2}>{tr('sda.rep.sec_achievement')}</h2>
          <div style={grid}>
            <BarChart title={tr('sda.rep.ch_ach_programmes')} labels={monthNames} series={[
              { name: tr('sda.rep.planned_programmes'), values: r.achievement.map((a) => a.plannedProgrammes), color: '#2563eb' },
              { name: tr('sda.rep.actual_programmes'), values: r.achievement.map((a) => a.actualProgrammes), color: '#0f766e' },
            ]} />
            <BarChart title={tr('sda.rep.ch_ach_benef')} labels={monthNames} series={[
              { name: tr('sda.rep.planned_beneficiaries'), values: r.achievement.map((a) => a.plannedBeneficiaries), color: '#2563eb' },
              { name: tr('sda.rep.actual_beneficiaries'), values: r.achievement.map((a) => a.actualBeneficiaries), color: '#0f766e' },
            ]} />
          </div>

          <div className="print-only-footer" style={{ display: 'none', marginTop: 18, paddingTop: 8, borderTop: '1px solid #cbd5e1', fontSize: 10, color: '#64748b' }}>
            {tr('sda.rep.print_footer')} · {r.generatedAt}
          </div>
        </div>
      )}
    </div>
  );
}
