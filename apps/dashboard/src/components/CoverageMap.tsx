'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { api, type CoverageMapData } from '../lib/api';
import {
  type Boundary, type CoverageBand, coverageBand, coveragePercent, districtFile, linkByName, linkOutlines, normalise,
} from '../lib/gn-map';
import DataTable, { type Column } from './DataTable';

type Ring = [number, number][];
type Outline = { name: string; r: Ring[] };
type Country = (Outline & { ds: Outline[] })[];
type Shape = { key: string; r: Ring[]; title: string; band: CoverageBand | 'unmatched'; overdue?: boolean; open?: () => void };
/** One table row: a district, a DS division or a GN division. */
type Row = { id: string; name: string; households: number; done: number; gnTotal: number; overdue: number; deadline: string; open?: () => void };
/** The opened DS division. Either side may be missing when its name could not be matched. */
type Ds = { id: string | null; outline: string | null };
type Lang = 'en' | 'si' | 'ta';

const BANDS = ['unsurveyed', 'low', 'mid', 'high', 'unmatched'] as const;
const WIDTH = 800;
const areaKey = (name: string) => normalise(name).replace('moneragala', 'monaragala');

const getJson = <T,>(url: string): Promise<T> =>
  fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(url))));

const total = (rows: { households: number; done: number }[]) => ({
  households: rows.reduce((n, r) => n + r.households, 0),
  done: rows.reduce((n, r) => n + r.done, 0),
});

export function CoverageMap() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const lang = language as Lang;
  const role = user?.role ?? '';
  const national = ['super_admin', 'admin', 'cg'].includes(role);
  const oneDs = role === 'sda' || role === 'cdc_secretary';
  const canLink = role === 'super_admin' || role === 'admin';

  const [districtId, setDistrictId] = useState<string>();
  const [chosenDs, setDs] = useState<Ds | null>(null);
  const [loaded, setLoaded] = useState<{ id: string; data: CoverageMapData } | null>(null);
  const [country, setCountry] = useState<Country | null>(null);
  const [file, setFile] = useState<{ url: string; boundaries: Boundary[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [pickedOutline, setPickedOutline] = useState('');
  const [pickedArea, setPickedArea] = useState('');
  const [linkFailed, setLinkFailed] = useState(false);

  const wanted = districtId ?? '';
  useEffect(() => {
    if (!user) return;
    let current = true;
    api.getCoverageMap(wanted || undefined)
      .then((data) => { if (current) { setLoaded({ id: wanted, data }); setFailed(false); } })
      .catch(() => current && setFailed(true));
    return () => { current = false; };
  }, [user, wanted, reload]);

  useEffect(() => {
    getJson<Country>('/geo/country.json').then(setCountry).catch(() => setFailed(true));
  }, []);

  const data = loaded?.id === wanted ? loaded.data : null;
  const district = data?.district ?? null;
  const url = district ? districtFile(areaKey(district.en)) : '';
  useEffect(() => {
    if (!url) return;
    let current = true;
    getJson<Boundary[]>(url)
      .then((boundaries) => current && setFile({ url, boundaries }))
      .catch(() => current && setFailed(true));
    return () => { current = false; };
  }, [url]);
  const boundaries = file && file.url === url ? file.boundaries : null;

  const links = useMemo(() => {
    if (!data || !district || !boundaries) return null;
    const areas = data.areas.map((a) => ({ ...a, dsName: a.dsEn, name: a.gnName }));
    return linkOutlines(boundaries, areas, district.en);
  }, [data, district, boundaries]);

  // SDA and CDC secretaries have one DS division, so they start inside it.
  const ds = useMemo<Ds | null>(() => {
    if (chosenDs || !oneDs || !data?.areas.length || !boundaries) return chosenDs;
    const first = data.areas[0];
    const names = [...new Set(boundaries.map((b) => b.d))];
    const index = [...linkByName(names, [first.dsEn], (n) => [n]).keys()][0];
    return { id: first.dsId, outline: names[index] ?? null };
  }, [chosenDs, oneDs, data, boundaries]);

  const label = useCallback((o: { en: string; si: string; ta: string }) => o[lang] || o.en, [lang]);
  const figures = useCallback(
    (name: string, households: number, done: number) =>
      `${name}: ${coveragePercent(households, done)}% (${done}/${households})`,
    [],
  );
  const openDistrict = useCallback((id: string) => { setDistrictId(id); setDs(null); setPickedOutline(''); }, []);
  const openDs = useCallback((next: Ds) => { setDs(next); setPickedOutline(''); setPickedArea(''); setLinkFailed(false); }, []);

  const level = useMemo((): { shapes: Shape[]; rows: Row[] } => {
    const empty = { shapes: [], rows: [] };
    if (!data || !country) return empty;

    if (!district) {
      const rows = data.districts.map((d) => ({
        ...d, name: label(d), overdue: 0, deadline: '', open: () => openDistrict(d.id),
      }));
      const linked = linkByName(country.map((o) => o.name), data.districts, (d) => [d.en]);
      const shapes = country.map((o, i): Shape => {
        const d = linked.get(i);
        return {
          key: o.name, r: o.r,
          title: d ? figures(label(d), d.households, d.done) : o.name,
          band: d ? coverageBand(d.households, d.done) : 'unmatched',
          open: d ? () => openDistrict(d.id) : undefined,
        };
      });
      return { shapes, rows };
    }

    const outlines = country.find((o) => areaKey(o.name) === areaKey(district.en))?.ds ?? [];
    const divisions = [...new Map(data.areas.map((a) => [a.dsId, { id: a.dsId, en: a.dsEn, si: a.dsSi, ta: a.dsTa }])).values()];
    const linkedDs = linkByName(outlines.map((o) => o.name), divisions, (d) => [d.en]);
    const outlineOf = (id: string) => outlines.find((_, i) => linkedDs.get(i)?.id === id)?.name ?? null;

    if (!ds) {
      const rows = divisions.map((d): Row => {
        const areas = data.areas.filter((a) => a.dsId === d.id);
        return {
          id: d.id, name: label(d), ...total(areas), gnTotal: areas.length,
          overdue: areas.filter((a) => a.overdue).length, deadline: '',
          open: () => openDs({ id: d.id, outline: outlineOf(d.id) }),
        };
      });
      const shapes = outlines.map((o, i): Shape => {
        const d = linkedDs.get(i);
        const row = d && rows.find((r) => r.id === d.id);
        return {
          key: o.name, r: o.r,
          title: row ? figures(row.name, row.households, row.done) : o.name,
          band: row ? coverageBand(row.households, row.done) : 'unmatched',
          overdue: !!row?.overdue,
          // Unmatched outlines open too, so an admin can link the GN divisions inside them.
          open: () => openDs({ id: d?.id ?? null, outline: o.name }),
        };
      });
      return { shapes, rows };
    }

    const rows = data.areas.filter((a) => a.dsId === ds.id).map((a): Row => ({
      id: a.gnId, name: `${a.gnNumber} ${a.gnName}`, households: a.households, done: a.done,
      gnTotal: 1, overdue: a.overdue ? 1 : 0, deadline: a.deadline ?? '',
    }));
    const shapes = (boundaries ?? []).flatMap((b, i): Shape[] => {
      const area = links?.matched.get(i);
      // A CDC secretary is only sent their own division, so only its outline is drawn.
      const inside = role === 'cdc_secretary' ? !!area : b.d === ds.outline || (!!area && area.dsId === ds.id);
      if (!inside || !links) return [];
      const key = links.keys[i];
      return [{
        key, r: b.r,
        title: area ? figures(area.gnName, area.households, area.done) : `${b.n}: ${t('gis.unmatched')}`,
        band: area ? coverageBand(area.households, area.done) : 'unmatched',
        overdue: area?.overdue,
        open: canLink ? () => { setPickedOutline(key); setPickedArea(area?.gnId ?? ''); setLinkFailed(false); } : undefined,
      }];
    });
    return { shapes, rows };
  }, [data, country, district, ds, boundaries, links, label, figures, openDistrict, openDs, canLink, role, t]);

  const drawing = useMemo(() => {
    const points = level.shapes.flatMap((s) => s.r.flat());
    if (!points.length) return null;
    let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) {
      [west, south, east, north] = [Math.min(west, x), Math.min(south, y), Math.max(east, x), Math.max(north, y)];
    }
    // Longitude degrees are slightly shorter than latitude degrees this far north.
    const stretch = Math.cos((((south + north) / 2) * Math.PI) / 180);
    const scale = WIDTH / ((east - west) * stretch);
    const path = (rings: Ring[]) => rings
      .map((ring) => `M${ring.map(([x, y]) => `${((x - west) * stretch * scale).toFixed(1)},${((north - y) * scale).toFixed(1)}`).join('L')}Z`)
      .join('');
    return { height: (north - south) * scale, paths: level.shapes.map((s) => ({ ...s, d: path(s.r) })) };
  }, [level.shapes]);

  const save = async (gnId: string, gnCode: string | null) => {
    try {
      await api.updateGnDivision(gnId, { gnCode });
      setLinkFailed(false);
      setPickedOutline('');
      setReload((n) => n + 1);
    } catch {
      setLinkFailed(true);
    }
  };

  if (failed) return <p role="alert" className="dash-alert bad">{t('gis.error')}</p>;
  if (!data || !country) return <div className="dash-card dash-skeleton" style={{ height: 420 }} aria-label={t('dash.loading')} />;

  const sum = total(level.rows);
  const unmatched = links?.unmatched ?? [];
  const opened = ds?.id ? data.areas.find((a) => a.dsId === ds.id) : undefined;
  const linkedIds = new Map([...(links?.matched ?? [])].map(([i, a]) => [links!.keys[i], a]));
  const current = linkedIds.get(pickedOutline);

  const columns: Column<Row>[] = [
    {
      key: 'name', label: t('gis.area'), value: (r) => r.name,
      render: (r) => (r.open ? <button type="button" className="gis-link" onClick={r.open}>{r.name}</button> : r.name),
    },
    { key: 'households', label: t('gis.households'), numeric: true, value: (r) => r.households },
    { key: 'done', label: t('gis.done'), numeric: true, value: (r) => r.done },
    {
      key: 'coverage', label: t('gis.coverage'), numeric: true,
      value: (r) => coveragePercent(r.households, r.done),
      render: (r) => `${coveragePercent(r.households, r.done)}%`,
    },
    ...(!district
      ? [{ key: 'gn', label: t('gis.gn_total'), numeric: true, value: (r: Row) => r.gnTotal }]
      : ds
        ? [{
          key: 'deadline', label: t('gis.deadline'), value: (r: Row) => r.deadline,
          render: (r: Row) => (r.overdue ? <strong className="gis-late">{r.deadline} ({t('gis.overdue')})</strong> : r.deadline || '–'),
        }]
        : [{ key: 'overdue', label: t('gis.overdue'), numeric: true, value: (r: Row) => r.overdue }]),
  ];

  return (
    <>
      <nav className="row">
        {national && <button type="button" className="btn-secondary" disabled={!district} onClick={() => { setDistrictId(undefined); setDs(null); }}>{t('gis.country')}</button>}
        {district && <button type="button" className="btn-secondary" disabled={!ds || oneDs} onClick={() => { setDs(null); setPickedOutline(''); }}>{label(district)}</button>}
        {opened && <strong>{opened[lang === 'si' ? 'dsSi' : lang === 'ta' ? 'dsTa' : 'dsEn'] || opened.dsEn}</strong>}
      </nav>

      <dl className="dash-tiles">
        <div><dt>{t('gis.households')}</dt><dd>{sum.households.toLocaleString()}</dd></div>
        <div><dt>{t('gis.done')}</dt><dd>{sum.done.toLocaleString()}</dd></div>
        <div><dt>{t('gis.coverage')}</dt><dd>{coveragePercent(sum.households, sum.done)}%</dd></div>
      </dl>

      <section className="dash-card">
        <ul className="gis-legend">
          {BANDS.map((b) => <li key={b}><i className={`gis-${b}`} />{t(`gis.${b}`)}</li>)}
          {district && <li><i className="gis-overdue" />{t('gis.overdue')}</li>}
        </ul>
        {drawing && (
          <svg viewBox={`-2 -2 ${WIDTH + 4} ${drawing.height + 4}`} className="gis-svg" aria-label={t('gis.title')}>
            {drawing.paths.map((s) => (
              <path
                key={s.key}
                d={s.d}
                fillRule="evenodd"
                vectorEffect="non-scaling-stroke"
                className={`gis-${s.band}${s.overdue ? ' gis-overdue' : ''}${s.open ? ' gis-open' : ''}${s.key === pickedOutline ? ' gis-picked' : ''}`}
                onClick={s.open}
              >
                <title>{s.title}</title>
              </path>
            ))}
          </svg>
        )}
        <p className="page-intro">{t('gis.hint')}</p>

        {canLink && ds && pickedOutline && (
          <div className="row" aria-live="polite">
            <span>{t('gis.link_outline')}: <strong>{pickedOutline}</strong></span>
            <label>
              {t('gis.link_area')}{' '}
              <select value={pickedArea} onChange={(e) => setPickedArea(e.target.value)}>
                <option value="">{t('gis.choose')}</option>
                {(current ? [current, ...unmatched] : unmatched).map((a) => (
                  <option key={a.gnId} value={a.gnId}>{a.dsEn} / {a.gnNumber} {a.gnName}</option>
                ))}
              </select>
            </label>
            {/* An outline already saved to another division must be unlinked first. */}
            <button type="button" className="btn-secondary" disabled={!pickedArea || current?.gnCode === pickedOutline} onClick={() => save(pickedArea, pickedOutline)}>
              {t('gis.link_save')}
            </button>
            {current?.gnCode && (
              <button type="button" className="btn-secondary" onClick={() => save(current.gnId, null)}>{t('gis.link_remove')}</button>
            )}
            {linkFailed && <p role="alert" className="dash-alert bad">{t('gis.link_error')}</p>}
          </div>
        )}

        {district && unmatched.length > 0 && (
          <details className="dash-note">
            <summary>{t('gis.unmatched_list')}: {unmatched.length}</summary>
            {unmatched.map((a) => `${a.dsEn} / ${a.gnNumber} ${a.gnName}`).join(', ')}
          </details>
        )}
        <small>OCHA COD-AB, Survey Department of Sri Lanka (CC BY 3.0 IGO)</small>
      </section>

      <DataTable
        key={`${district?.id ?? ''}/${ds?.id ?? ''}`}
        title={t('gis.area')}
        rows={level.rows}
        columns={columns}
        rowKey={(r) => r.id}
        empty={t('dash.empty')}
        initialSort={{ key: 'coverage', desc: false }}
      />
    </>
  );
}
