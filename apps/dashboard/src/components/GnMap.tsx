'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import type { RedeploymentPlan } from '../lib/api';
import { type Boundary, districtFile, linkByName, matchAreas } from '../lib/gn-map';

type Area = RedeploymentPlan['areas'][number];

const WIDTH = 800;

export function GnMap({ areas, colours }: { areas: Area[]; colours: Record<Area['status'], string> }) {
  const { t } = useLanguage();
  const districts = useMemo(() => [...new Set(areas.map((a) => a.districtName))].sort(), [areas]);
  const [chosen, setChosen] = useState('');
  const district = districts.includes(chosen) ? chosen : districts[0];
  const [loaded, setLoaded] = useState<{ district: string; boundaries: Boundary[] | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!district) return;
    let current = true;
    fetch(districtFile(district))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((boundaries) => current && setLoaded({ district, boundaries }))
      .catch(() => current && setLoaded({ district, boundaries: null }));
    return () => {
      current = false;
    };
  }, [district]);

  const view = useMemo(() => {
    if (!loaded?.boundaries || loaded.district !== district) return null;
    const mine = areas.filter((a) => a.districtName === district);
    // Zoom to the DS divisions that have data. If no DS name matches, show the whole district.
    const mapDs = [...new Set(loaded.boundaries.map((b) => b.d))];
    const dsLinks = linkByName(mapDs, [...new Set(mine.map((a) => a.dsName))], (ds) => [ds]);
    const withData = new Set([...dsLinks.keys()].map((i) => mapDs[i]));
    const inDs = loaded.boundaries.filter((b) => withData.has(b.d));
    const shown = inDs.length ? inDs : loaded.boundaries;
    const points = shown.flatMap((b) => b.r.flat());
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const min = (v: number[]) => v.reduce((a, b) => Math.min(a, b));
    const max = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
    const [west, east, south, north] = [min(xs), max(xs), min(ys), max(ys)];
    // Longitude degrees are slightly shorter than latitude degrees this far north.
    const stretch = Math.cos((((south + north) / 2) * Math.PI) / 180);
    const scale = WIDTH / ((east - west) * stretch);
    const paths = shown.map((b) =>
      b.r
        .map((ring) => `M${ring.map(([x, y]) => `${((x - west) * stretch * scale).toFixed(1)},${((north - y) * scale).toFixed(1)}`).join('L')}Z`)
        .join(''),
    );
    return { shown, paths, height: (north - south) * scale, ...matchAreas(shown, mine) };
  }, [loaded, district, areas]);

  if (!district) return null;
  const picked = areas.find((a) => a.gnId === selected);
  const summary = (a: Area) =>
    `${a.gnName}: ${a.donePercent}% ${t('redeploy.done')}, ${a.remaining} ${t('redeploy.left')}, ${a.agents} ${t('redeploy.agents')}`;

  return (
    <div style={{ marginBottom: '1rem' }}>
      {districts.length > 1 && (
        <label>
          {t('redeploy.district')}{' '}
          <select value={district} onChange={(e) => { setChosen(e.target.value); setSelected(null); }}>
            {districts.map((d) => <option key={d}>{d}</option>)}
          </select>
        </label>
      )}
      {loaded?.district === district && !loaded.boundaries && (
        <p role="alert" className="notice notice-error">{t('redeploy.map_error')}</p>
      )}
      {view && (
        <>
          <svg viewBox={`0 0 ${WIDTH} ${view.height}`} role="img" aria-label={t('redeploy.title')} style={{ display: 'block', width: '100%', maxHeight: '70vh' }}>
            {view.paths.map((d, i) => {
              const area = view.matched.get(i);
              return (
                <path
                  key={i}
                  d={d}
                  fill={area ? colours[area.status] : 'transparent'}
                  fillOpacity={area && area.gnId === selected ? 1 : 0.65}
                  fillRule="evenodd"
                  stroke="currentColor"
                  strokeOpacity={0.4}
                  vectorEffect="non-scaling-stroke"
                  onClick={() => setSelected(area?.gnId ?? null)}
                >
                  <title>{area ? summary(area) : view.shown[i].n}</title>
                </path>
              );
            })}
          </svg>
          <p aria-live="polite">{picked ? summary(picked) : t('redeploy.map_hint')}</p>
          {view.unmatched.length > 0 && (
            <p className="notice notice-error">
              {t('redeploy.unmatched')}: {view.unmatched.map((a) => `${a.dsName} / ${a.gnName}`).join(', ')}
            </p>
          )}
          <small>OCHA COD-AB, Survey Department of Sri Lanka (CC BY 3.0 IGO)</small>
        </>
      )}
    </div>
  );
}
