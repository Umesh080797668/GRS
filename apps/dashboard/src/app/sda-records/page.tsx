'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import { currentMonthValue, entryPlaceText } from '../../lib/sda';
import type { SdaProgramme } from '../../lib/sda';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';

type Tab = 'pethikada' | 'plan' | 'activities' | 'upcoming';
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const name = (o: any, lang: string, base = 'name') => {
  const en = o?.[`${base}En`];
  return (lang === 'si' ? o?.[`${base}Si`] : lang === 'ta' ? o?.[`${base}Ta`] : en) || en || '—';
};

/** Super admin: read-only browser for what every SDA has entered in the four SDA forms. */
export default function SdaRecordsPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const { t, lang } = useLanguage();
  const L = lang === 'ta' ? 'en' : lang;

  const [districts, setDistricts] = useState<any[]>([]);
  const [districtId, setDistrictId] = useState('');
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('pethikada');
  const [year, setYear] = useState(new Date().getFullYear());
  // What is typed; `year` only changes once it is a complete, valid year.
  const [yearText, setYearText] = useState(String(year));
  const typeYear = (text: string) => {
    setYearText(text);
    const y = Number(text);
    if (y >= 2020 && y <= 2100) setYear(y);
  };
  const [month, setMonth] = useState(currentMonthValue());
  const [data, setData] = useState<any>(null);
  // Which tab the loaded data belongs to — avoids rendering one tab with another tab's data
  const [dataTab, setDataTab] = useState<Tab | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  const [entered, setEntered] = useState<'' | 'yes' | 'no'>('');
  const loadSeq = useRef(0);
  const isSuper = user?.role === 'super_admin';

  useEffect(() => {
    if (authLoading || !user) return;
    if (!isSuper) router.replace('/progress');
  }, [authLoading, user, isSuper, router]);

  useEffect(() => {
    if (!isSuper) return;
    api.getDistricts().then(setDistricts).catch(() => undefined);
  }, [isSuper]);

  useEffect(() => {
    if (!isSuper) return;
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getSdaAdminOverview({ districtId: districtId || undefined, year })
      .then((res) => active && setOverview(res))
      .catch((err: any) => active && setError(err?.message || 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [isSuper, districtId, year]);

  const byCode = useMemo<Record<string, SdaProgramme>>(
    () => Object.fromEntries((overview?.programmes?.items ?? []).map((p: SdaProgramme) => [p.code, p])),
    [overview],
  );
  const progName = (code: string) => {
    const p = byCode[code];
    return p ? `${p.code}. ${L === 'si' ? p.nameSi : p.nameEn}` : code;
  };

  const loadData = useCallback(async () => {
    if (!selected) return;
    const seq = ++loadSeq.current;
    setDataLoading(true);
    setError(null);
    setData(null);
    setDataTab(null);
    try {
      const result = await api.getSdaAdminData(tab, { dsId: selected.dsId, year, month });
      if (seq !== loadSeq.current) return;
      setData(result);
      setDataTab(tab);
    } catch (err: any) {
      if (seq !== loadSeq.current) return;
      setData(null);
      setDataTab(null);
      setError(err?.message || 'Failed to load');
    } finally {
      if (seq === loadSeq.current) setDataLoading(false);
    }
  }, [selected, tab, year, month]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const labels = { dsOffice: t('sda.entry.ds_office'), districtSecretariat: t('sda.entry.district_secretariat') };
  const yn = (v: boolean) => (v ? t('sda.yes') : t('sda.no'));

  const renderEntries = (items: any[], upcoming: boolean) => (
    <div className="dash-card dash-scroll">
      <table className="dash-table">
        <thead>
          <tr>
            <th>{t('sda.serial_no')}</th><th>{t('sda.date')}</th><th>{t('sda.entry.programme')}</th>
            <th>{upcoming ? t('sda.entry.target_beneficiaries') : t('sda.entry.beneficiaries')}</th><th>{t('sda.entry.place')}</th>
            {upcoming && <th>{t('sda.up.status')}</th>}<th>{t('sda.entry.remarks')}</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && <tr><td colSpan={7} className="text-muted" style={{ textAlign: 'center', padding: '1rem' }}>{t('sda.entry.empty')}</td></tr>}
          {items.map((e, i) => (
            <tr key={e.id}>
              <td>{i + 1}</td><td>{e.entryDate}</td>
              <td>{progName(e.programmeCode)}{e.activityText ? ` — ${e.activityText}` : ''}</td>
              <td>{e.beneficiariesCount ?? '—'}</td>
              <td>{entryPlaceText({ gnName: e.gn?.gnName ?? null, gnNumber: e.gn?.gnNumber ?? null, schoolName: e.school?.name ?? null, placeText: e.placeText }, byCode[e.programmeCode], labels) || '—'}</td>
              {upcoming && (
                <td>
                  {e.status === 'cancelled' ? (<><span className="badge badge-danger">{t('sda.up.cancelled')}</span><div className="text-muted" style={{ fontSize: 12 }}>{e.cancellationReason}</div></>) : <span className="badge badge-info">{t('sda.up.planned')}</span>}
                </td>
              )}
              <td>{e.remarks || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const tabBtn = (k: Tab, label: string) => (
    <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>
  );

  const profile = data?.profile;
  const planProgs = (overview?.programmes?.items ?? []).filter((p: SdaProgramme) => p.inPlan);

  const rows: any[] = overview?.items ?? [];
  const sum = (key: string) => rows.reduce((total, r) => total + (r[key] || 0), 0);
  const shownRows = entered ? rows.filter((r) => !!r.hasPethikadaProfile === (entered === 'yes')) : rows;
  const count = (key: string, label: string): Column<any> => ({ key, label: t(label), numeric: true, value: (r) => r[key] || 0 });
  const columns: Column<any>[] = [
    { key: 'district', label: t('sda.district'), value: (r) => name(r, lang, 'districtName') },
    { key: 'ds', label: t('sda.ds_division'), value: (r) => name(r, lang, 'dsName'), render: (r) => <strong>{name(r, lang, 'dsName')}</strong> },
    { key: 'officers', label: t('sda.adm.officers'), value: (r) => r.officers.join(', '), render: (r) => r.officers.length ? r.officers.join(', ') : <span className="dash-score">{t('sda.adm.no_officer')}</span> },
    { key: 'pethikada', label: t('sda.adm.pethikada_status'), value: (r) => (r.hasPethikadaProfile ? r.pethikadaUpdatedOn ?? '' : ''), render: (r) => r.hasPethikadaProfile ? <span className="dash-pill ok">{t('sda.adm.updated')}: {r.pethikadaUpdatedOn ?? '—'}</span> : <span className="text-muted">{t('sda.adm.not_entered')}</span> },
    count('schools', 'sda.adm.schools'),
    count('institutes', 'sda.adm.institutes'),
    count('planCells', 'sda.adm.plan_cells'),
    count('activities', 'sda.adm.activities'),
    count('upcoming', 'sda.adm.upcoming'),
    { key: 'view', label: t('sda.actions'), value: () => '', render: (r) => <button type="button" className="btn-secondary" onClick={() => { setSelected(r); setTab('pethikada'); setData(null); }}>{t('sda.adm.view')}</button> },
  ];

  return (
    <Shell activePath="/sda-records">
      <div className="page dash">
        <PageHeader title={t('sda.adm.title')} description={t('sda.adm.subtitle')} />

        {error && (
          <div role="alert" className="notice notice-error">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {!selected && (
          <>
            <div className="dash-bar">
              <div className="dash-field">
                <label htmlFor="adm-district">{t('sda.district')}</label>
                <select id="adm-district" value={districtId} onChange={(e) => setDistrictId(e.target.value)}>
                  <option value="">{t('sda.adm.all_districts')}</option>
                  {districts.map((d: any) => <option key={d.id} value={d.id}>{name(d, lang)}</option>)}
                </select>
              </div>
              <div className="dash-field">
                <label htmlFor="adm-year">{t('sda.year')}</label>
                <input id="adm-year" type="number" min={2020} max={2100} value={yearText} onChange={(e) => typeYear(e.target.value)} onBlur={() => setYearText(String(year))} />
              </div>
            </div>
            {loading ? (
              <div className="dash-card dash-skeleton" style={{ height: 320 }} aria-label={t('sda.loading')} />
            ) : (
              <>
                <dl className="dash-tiles">
                  <div><dt>{t('sda.ds_division')}</dt><dd>{rows.length}</dd></div>
                  <div><dt>{t('sda.adm.pethikada_status')}</dt><dd>{rows.filter((r) => r.hasPethikadaProfile).length} / {rows.length}</dd></div>
                  <div><dt>{t('sda.adm.no_officer')}</dt><dd>{rows.filter((r) => !r.officers.length).length}</dd></div>
                  <div><dt>{t('sda.adm.activities')}</dt><dd>{sum('activities').toLocaleString()}</dd></div>
                  <div><dt>{t('sda.adm.upcoming')}</dt><dd>{sum('upcoming').toLocaleString()}</dd></div>
                </dl>
                <DataTable
                  title={t('sda.adm.title')}
                  rows={shownRows}
                  columns={columns}
                  rowKey={(r) => r.dsId}
                  empty={t('dash.empty')}
                >
                  <select value={entered} onChange={(e) => setEntered(e.target.value as '' | 'yes' | 'no')} aria-label={t('sda.adm.pethikada_status')}>
                    <option value="">{t('dash.all')}</option>
                    <option value="yes">{t('sda.adm.updated')}</option>
                    <option value="no">{t('sda.adm.not_entered')}</option>
                  </select>
                </DataTable>
              </>
            )}
          </>
        )}

        {selected && (
          <>
            <div className="dash-card dash-toolbar" style={{ justifyContent: 'flex-start' }}>
              <button type="button" className="btn-secondary" onClick={() => { setSelected(null); setData(null); }}><ArrowLeft size={14} /> {t('sda.adm.back')}</button>
              <strong>{name(selected, lang, 'dsName')}</strong>
              <span className="text-muted">{name(selected, lang, 'districtName')}</span>
              <span className="text-muted">{selected.officers.join(', ')}</span>
            </div>
            <div className="dash-tabs" role="group">
              {tabBtn('pethikada', t('nav.sda_pethikada'))}
              {tabBtn('plan', t('nav.sda_plan'))}
              {tabBtn('activities', t('nav.sda_activities'))}
              {tabBtn('upcoming', t('nav.sda_upcoming'))}
            </div>
            <div className="dash-tools">
              {tab === 'plan' && (
                <input type="number" aria-label={t('sda.year')} min={2020} max={2100} className="input-field" style={{ width: 100 }} value={yearText} onChange={(e) => typeYear(e.target.value)} onBlur={() => setYearText(String(year))} />
              )}
              {(tab === 'activities' || tab === 'upcoming') && (
                <input type="month" aria-label={t('sda.month')} className="input-field" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
              )}
            </div>

            {dataLoading && <div className="text-muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Loader2 size={16} className="animate-spin" /> {t('sda.loading')}</div>}

            {!dataLoading && data && dataTab === 'pethikada' && tab === 'pethikada' && (
              <div style={{ display: 'grid', gap: 16 }}>
                {!profile && (data.schools ?? []).length === 0 && (data.institutes ?? []).length === 0 ? (
                  <p className="empty-state">{t('sda.adm.no_data')}</p>
                ) : (
                  <>
                    <div className="dash-card dash-facts">
                      <div>{t('sda.pk.date_of_update')}: <strong>{profile?.dataUpdatedOn ?? '—'}</strong></div>
                      <div>{t('sda.pk.no_institute')}: <strong>{yn(!!profile?.noVocationalInstitute)}</strong></div>
                      <div>{t('sda.pk.ind_lt50')}: <strong>{profile?.industriesLt50 ?? '—'}</strong> · {t('sda.pk.ind_50_100')}: <strong>{profile?.industries50100 ?? '—'}</strong> · {t('sda.pk.ind_100_500')}: <strong>{profile?.industries100500 ?? '—'}</strong> · {t('sda.pk.ind_gt500')}: <strong>{profile?.industriesGt500 ?? '—'}</strong> · {t('sda.pk.ind_none')}: <strong>{yn(!!profile?.noIndustries)}</strong></div>
                      <div>{t('sda.pk.sec_self')}: <strong>{profile?.selfEmploymentOpportunities || '—'}</strong></div>
                      <div>{t('sda.pk.sec_population')}: <strong>{profile?.totalPopulation ?? '—'}</strong> · {t('sda.pk.sec_gn')}: <strong>{profile?.gnDivisionCount ?? '—'}</strong> ({t('sda.pk.system_gn_count')}: {data.suggestedGnDivisionCount})</div>
                    </div>
                    <div className="dash-card dash-scroll">
                      <table className="dash-table">
                        <thead><tr><th>{t('sda.pk.school_name')}</th><th>{t('sda.pk.school_type')}</th><th>{t('sda.pk.medium')}</th><th>{t('sda.pk.up_to_ol')}</th><th>{t('sda.pk.up_to_al')}</th><th>{t('sda.pk.al_streams')}</th>{[9, 10, 11, 12, 13].map((g) => <th key={g}>{t('sda.pk.grade')} {g}</th>)}</tr></thead>
                        <tbody>
                          {(data.schools ?? []).length === 0 && <tr><td colSpan={11} className="text-muted" style={{ textAlign: 'center', padding: '1rem' }}>{t('sda.pk.empty_schools')}</td></tr>}
                          {(data.schools ?? []).map((s: any) => (
                            <tr key={s.id}>
                              <td>{s.name}</td><td>{t(`sda.type.${s.schoolType}`)}</td><td>{t(`sda.medium.${s.medium}`)}</td><td>{yn(s.upToOl)}</td><td>{yn(s.upToAl)}</td>
                              <td>{(s.alStreams || []).map((x: string) => t(`sda.stream.${x}`)).join(', ') || '—'}</td>
                              <td>{s.studentsGrade9 ?? '—'}</td><td>{s.studentsGrade10 ?? '—'}</td><td>{s.studentsGrade11 ?? '—'}</td><td>{s.studentsGrade12 ?? '—'}</td><td>{s.studentsGrade13 ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="dash-card dash-scroll">
                      <table className="dash-table">
                        <thead><tr><th>{t('sda.pk.institute_name')}</th><th>{t('sda.pk.school_type')}</th><th>{t('sda.pk.tvec_reg_no')}</th><th>{t('sda.pk.medium')}</th><th>{t('sda.pk.courses')}</th><th>{t('sda.pk.dropouts')}</th></tr></thead>
                        <tbody>
                          {(data.institutes ?? []).length === 0 && <tr><td colSpan={6} className="text-muted" style={{ textAlign: 'center', padding: '1rem' }}>{t('sda.pk.empty_institutes')}</td></tr>}
                          {(data.institutes ?? []).map((i: any) => (
                            <tr key={i.id}>
                              <td>{i.name}</td><td>{t(`sda.type.${i.instituteType}`)}</td><td>{i.tvecRegNo || '—'}</td><td>{t(`sda.medium.${i.medium}`)}</td>
                              <td>{(i.courses || []).length === 0 ? '—' : (i.courses as any[]).map((c, n) => (<div key={n} style={{ fontSize: 12 }}>{c.name} · {c.qualification === 'nvq' ? t('sda.pk.nvq') : t('sda.pk.non_nvq')} · {t(`sda.medium.${c.language}`)}{c.duration ? ` · ${c.duration}` : ''}{c.startDate ? ` · ${c.startDate} → ${c.endDate || '…'}` : ''}</div>))}</td>
                              <td className="numeric">{i.dropoutsLastYear ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {!dataLoading && data && dataTab === 'plan' && tab === 'plan' && (
              <div className="dash-card dash-scroll dash-pin">
                <table className="dash-table" style={{ minWidth: 1300 }}>
                  <thead>
                    <tr>
                      <th rowSpan={2}>{t('sda.plan.programme')}</th>
                      {MONTHS.map((m) => <th key={m} colSpan={2} style={{ textAlign: 'center' }}>{t(`sda.m.${m}`)}</th>)}
                      <th colSpan={2} style={{ textAlign: 'center' }}>{t('sda.total')}</th>
                    </tr>
                    <tr>
                      {[...MONTHS, 13].map((m) => (<React.Fragment key={m}><th style={{ fontSize: 11 }}>{t('sda.plan.programmes')}</th><th style={{ fontSize: 11 }}>{t('sda.plan.beneficiaries')}</th></React.Fragment>))}
                    </tr>
                  </thead>
                  <tbody>
                    {planProgs.map((p: SdaProgramme) => {
                      const cell = (m: number) => (data.cells ?? []).find((c: any) => c.programmeCode === p.code && c.month === m);
                      const tot = data.totals?.[p.code];
                      return (
                        <tr key={p.code}>
                          <td>{progName(p.code)}</td>
                          {MONTHS.map((m) => (<React.Fragment key={m}><td className="numeric">{cell(m)?.programmesCount || ''}</td><td className="numeric">{p.hasTarget ? cell(m)?.beneficiaries || '' : '—'}</td></React.Fragment>))}
                          <td className="numeric"><strong>{tot?.programmesCount ?? 0}</strong></td><td className="numeric"><strong>{p.hasTarget ? tot?.beneficiaries ?? 0 : '—'}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {!dataLoading && data && dataTab === 'activities' && tab === 'activities' && renderEntries(data.items ?? [], false)}
            {!dataLoading && data && dataTab === 'upcoming' && tab === 'upcoming' && renderEntries(data.items ?? [], true)}
          </>
        )}
      </div>
    </Shell>
  );
}
