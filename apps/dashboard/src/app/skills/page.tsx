'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Shell } from '../../components/Shell';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type SkillsDemand } from '../../lib/api';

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

  return (
    <Shell activePath="/skills">
      <div className="page dash">
        <PageHeader title={t('skills.title')} description={t('skills.intro')}>
          <select value={level} onChange={(e) => setLevel(e.target.value as Level)} aria-label={t('skills.area')}>
            <option value="ds">{t('skills.ds')}</option>
            <option value="district">{t('skills.district')}</option>
          </select>
        </PageHeader>

        {failed && <p role="alert" className="dash-alert bad">{t('skills.error')}</p>}
        {!data && !failed && <div className="dash-card dash-skeleton" style={{ height: 320 }} aria-label={t('dash.loading')} />}

        {data && (
          <>
            <div className="dash-tabs" role="group">
              {(['streams', 'jobs'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`skills.${k}`)}</button>
              ))}
            </div>

            <dl className="dash-tiles">
              <div><dt>{t('dash.interest')}</dt><dd>{view.total.toLocaleString()}</dd></div>
              <div><dt>{t('dash.skills_count')}</dt><dd>{view.skills}</dd></div>
              <div><dt>{t('dash.areas_count')}</dt><dd>{view.areas}</dd></div>
              {kind === 'streams' && <div><dt>{t('dash.gaps')}</dt><dd>{gaps}</dd></div>}
            </dl>
            <p className="dash-note">{t('dash.approx')}</p>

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
              </section>
            )}

            <DataTable
              key={kind}
              title={t(`skills.${kind}`)}
              rows={tableRows}
              columns={columns}
              rowKey={(r) => `${r.areaId}|${r.code}`}
              empty={t('skills.empty')}
              initialSort={{ key: 'interested', desc: true }}
            >
              {kind === 'streams' && (
                <select value={action} onChange={(e) => setAction(e.target.value)} aria-label={t('skills.action')}>
                  <option value="">{t('skills.action')}: {t('dash.all')}</option>
                  {actions.map((a) => <option key={a} value={a}>{t(`skills.${a}`)}</option>)}
                </select>
              )}
            </DataTable>
          </>
        )}
      </div>
    </Shell>
  );
}
