'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BriefcaseBusiness, ChartNoAxesCombined, Check, ChevronDown, Download, GraduationCap,
  Info, Layers, Lightbulb, MapPin, Table, UsersRound, ArrowRight,
} from 'lucide-react';
import { Shell } from '../../components/Shell';
import PageHero from '../../components/PageHero';
import { BookCover, EmptySearchArt } from '../../components/SkillsArt';
import DataTable, { type Column } from '../../components/DataTable';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type SkillsDemand } from '../../lib/api';
import { downloadFile, sanitizeCsvCell } from '../../lib/utils';

type Level = 'ds' | 'district';
type Kind = 'streams' | 'jobs';
type Row = SkillsDemand['streams'][number];

export default function SkillsPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const [level, setLevel] = useState<Level>('ds');
  const [kind, setKind] = useState<Kind>('streams');
  const [action, setAction] = useState('');
  const [data, setData] = useState<SkillsDemand | null>(null);
  const [failed, setFailed] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  // Switching back to a level already seen is instant; a reload fetches fresh figures.
  const cache = useRef<Partial<Record<Level, SkillsDemand>>>({});

  useEffect(() => {
    if (!user) return;
    let live = true;
    setFailed(false);
    setData(cache.current[level] ?? null);
    if (cache.current[level]) return;
    api.getSkillsDemand(level)
      .then((d) => {
        if (!live) return;
        cache.current[level] = d;
        setData(d);
      })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [user, level]);

  const lang = language as 'si' | 'ta' | 'en';

  const view = useMemo(() => {
    const areas = new Map(data?.areas.map((a) => [a.id, a[lang]]));
    const labels = new Map(data?.labels.map((l) => [l.code, l[lang]]));
    const rows: Row[] = data?.[kind] ?? [];
    const bySkill = new Map<string, number>();
    for (const r of rows) bySkill.set(r.code, (bySkill.get(r.code) ?? 0) + r.interested);
    return {
      rows,
      areaName: (id: string) => areas.get(id) ?? '',
      skillName: (code: string) => labels.get(code) ?? code,
      top: [...bySkill].sort((a, b) => b[1] - a[1]).slice(0, 8),
      total: rows.reduce((sum, r) => sum + r.interested, 0),
      skills: bySkill.size,
      areas: new Set(rows.map((r) => r.areaId)).size,
    };
  }, [data, kind, lang]);

  // Only training streams carry a suggested course action.
  const gaps = data?.streams.filter((r) => r.action === 'open' || r.action === 'expand').length ?? 0;
  const actions = [...new Set((data?.streams ?? []).map((r) => r.action))];
  const tableRows = kind === 'streams' && action ? view.rows.filter((r) => r.action === action) : view.rows;

  const columns: Column<Row>[] = [
    { key: 'area', label: t('skills.area'), value: (r) => view.areaName(r.areaId) },
    { key: 'skill', label: t('skills.skill'), value: (r) => view.skillName(r.code), render: (r) => <strong>{view.skillName(r.code)}</strong> },
    { key: 'interested', label: t('skills.interested'), numeric: true, value: (r) => r.interested },
    { key: 'untrained', label: t('skills.untrained'), numeric: true, value: (r) => r.untrained ?? -1, render: (r) => r.untrained ?? t('skills.withheld') },
    ...(kind === 'streams'
      ? [
        { key: 'courses', label: t('skills.courses'), numeric: true, value: (r: Row) => r.courses ?? 0 },
        { key: 'action', label: t('skills.action'), value: (r: Row) => t(`skills.${r.action}`) },
      ]
      : []),
  ];

  const peak = view.top[0]?.[1] || 1;

  const exportCsv = () => {
    const lines = [
      columns.map((c) => c.label),
      ...tableRows.map((r) => columns.map((c) => (c.key === 'untrained' ? r.untrained ?? t('skills.withheld') : c.value(r)))),
    ].map((cells) => cells.map(sanitizeCsvCell).join(','));
    downloadFile(lines.join('\n'), `skills-${kind}-${level}.csv`);
  };

  // Each tile says why it is empty, or what its figure counts.
  const tiles = [
    ['mint', UsersRound, t('dash.interest'), view.total, t(view.total ? 'skills.interest_note' : 'skills.interest_none')],
    ['blue', GraduationCap, t('dash.skills_count'), view.skills, t(view.skills ? 'skills.skills_note' : 'skills.skills_none')],
    ['violet', MapPin, t('dash.areas_count'), view.areas, t(view.areas ? 'skills.areas_note' : 'skills.areas_none')],
    ...(kind === 'streams'
      ? [['teal', ChartNoAxesCombined, t('dash.gaps'), gaps, t(gaps ? 'skills.gaps_note' : 'skills.gaps_none')] as const]
      : []),
  ] as const;

  return (
    <Shell activePath="/skills">
      <div className="page-container dash sk-page">
        <PageHero icon={<ChartNoAxesCombined size={40} strokeWidth={3} />} current={t('skills.title')} title={t('skills.title')} description={t('skills.intro')}>
          <span className="sk-select page-hero-btn">
            <Layers size={18} aria-hidden="true" />
            <select value={level} onChange={(e) => setLevel(e.target.value as Level)} aria-label={t('skills.area')}>
              <option value="ds">{t('skills.ds')}</option>
              <option value="district">{t('skills.district')}</option>
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </span>
        </PageHero>

        {failed && <p role="alert" className="dash-alert bad">{t('skills.error')}</p>}
        {!data && !failed && <div className="dash-card dash-skeleton" style={{ height: 320 }} aria-label={t('dash.loading')} />}

        {data && (
          <>
            <div className="dash-tabs sk-tabs" role="group">
              {([['streams', ChartNoAxesCombined], ['jobs', BriefcaseBusiness]] as const).map(([k, Icon]) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}><Icon size={18} aria-hidden="true" />{t(`skills.${k}`)}</button>
              ))}
            </div>

            <dl className="sk-tiles">
              {tiles.map(([tone, Icon, label, value, note]) => (
                <div key={tone} className={tone}>
                  <span aria-hidden="true"><Icon size={28} /></span>
                  <dt>{label}</dt>
                  <dd>{value.toLocaleString()}</dd>
                  <dd className="sk-note">{note}</dd>
                </div>
              ))}
            </dl>

            {view.top.length > 0 && (
              <section className="dash-card">
                <h2>{t('dash.top')}</h2>
                <div className="dash-bars">
                  {view.top.map(([code, n]) => (
                    <div key={code} style={{ display: 'contents' }}>
                      <span>{view.skillName(code)}</span>
                      <i style={{ width: `${(n / peak) * 100}%` }} />
                      <strong>{n.toLocaleString()}</strong>
                    </div>
                  ))}
                </div>
                <p className="dash-note">{t('dash.approx')}</p>
              </section>
            )}

            <DataTable
              key={kind}
              icon={<Table size={20} aria-hidden="true" />}
              title={t(`skills.${kind}`)}
              countLabel={(count) => t('skills.results').replace('{count}', String(count))}
              rows={tableRows}
              columns={columns}
              rowKey={(r) => `${r.areaId}|${r.code}`}
              empty={
                <div className="sk-empty">
                  <EmptySearchArt />
                  <strong>{t('skills.empty')}</strong>
                  <span>{t('skills.empty_hint')}</span>
                </div>
              }
              initialSort={{ key: 'interested', desc: true }}
            >
              {kind === 'streams' && (
                <span className="sk-select">
                  <Lightbulb size={17} className="sk-bulb" aria-hidden="true" />
                  <select value={action} onChange={(e) => setAction(e.target.value)} aria-label={t('skills.action')}>
                    <option value="">{t('skills.action')}: {t('dash.all')}</option>
                    {actions.map((a) => <option key={a} value={a}>{t(`skills.${a}`)}</option>)}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </span>
              )}
              {tableRows.length > 0 && (
                <button type="button" className="rp-btn" onClick={exportCsv}><Download size={15} />{t('skills.export')}</button>
              )}
            </DataTable>
          </>
        )}

        <section className="sk-about">
          <div>
            <span className="sk-about-icon" aria-hidden="true"><Info size={20} /></span>
            <div>
              <h2>{t('skills.about_title')}</h2>
              <p>{t('skills.about_text')}</p>
              <button type="button" className="rp-btn primary" aria-expanded={showHelp} aria-controls="skills-help" onClick={() => setShowHelp(!showHelp)}>
                <ChartNoAxesCombined size={15} />{t('skills.learn_more')}<ArrowRight size={15} />
              </button>
              {showHelp && <p id="skills-help" className="sk-help">{t('skills.help')}</p>}
            </div>
          </div>
          <div>
            <span className="sk-tick big" aria-hidden="true"><Check size={15} /></span>
            <div>
              <h2>{t('skills.tips_title')}</h2>
              <ul>
                {['tip_filter', 'tip_suggestion', 'tip_export'].map((key) => (
                  <li key={key}><span className="sk-tick" aria-hidden="true"><Check size={11} /></span>{t(`skills.${key}`)}</li>
                ))}
              </ul>
            </div>
          </div>
          <BookCover />
        </section>
      </div>
    </Shell>
  );
}
