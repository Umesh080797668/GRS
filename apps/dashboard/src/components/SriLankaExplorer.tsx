'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { api, type MapArea, type MapData } from '../lib/api';
import { Crosshair, MapPin } from 'lucide-react';
import MapPeople from './MapPeople';
import { type Boundary, districtFile, linkByName, normalise } from '../lib/gn-map';

type Point = [number, number];
type Outline = { name: string; c: Point; r: Point[][] };
type District = Outline & { ds: Outline[] };
type Box = [number, number, number, number];
type Parent = { districtId?: string; dsId?: string };
type Shape = { key: string; row?: MapArea; label: string; d: string; at: Point; box: Box; rings: Point[][] };

const TEXT = {
  en: { title: 'People surveyed', all: 'Sri Lanka', total: 'Total', hint: 'Select an area to open it.', error: 'The map could not be loaded.', loading: 'Loading map…', figures: 'Figures are illustrative: more figures mean more people surveyed, not exact locations.' },
  si: { title: 'සමීක්ෂණය කළ ජනගහනය', all: 'ශ්‍රී ලංකාව', total: 'එකතුව', hint: 'විවෘත කිරීමට ප්‍රදේශයක් තෝරන්න.', error: 'සිතියම පූරණය කළ නොහැකි විය.', loading: 'සිතියම පූරණය වෙමින්…', figures: 'රූප නිදර්ශන පමණි: රූප වැඩි වීමෙන් සමීක්ෂණය කළ පිරිස වැඩි බව පෙන්වයි. ඒවා නිශ්චිත ස්ථාන නොවේ.' },
  ta: { title: 'கணக்கெடுக்கப்பட்ட மக்கள்', all: 'இலங்கை', total: 'மொத்தம்', hint: 'திறக்க ஒரு பகுதியைத் தேர்ந்தெடுக்கவும்.', error: 'வரைபடத்தை ஏற்ற முடியவில்லை.', loading: 'வரைபடம் ஏற்றப்படுகிறது…', figures: 'உருவங்கள் விளக்கத்திற்கு மட்டுமே: அதிக உருவங்கள் அதிகம் பேர் கணக்கெடுக்கப்பட்டதைக் காட்டும்; அவை சரியான இடங்கள் அல்ல.' },
};

// Longitude degrees are slightly shorter than latitude degrees this far north.
const project = ([x, y]: Point): Point => [x * 991, -y * 1000];

// Spellings that differ between the boundary files and the area list.
const key = (name: string) => normalise(name).replace('moneragala', 'monaragala');

function shape(id: string, rings: Point[][], row: MapArea | undefined, label: string, centre?: Point): Shape {
  const projected = rings.map((ring) => ring.map(project));
  const points = projected.flat();
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
  }
  return {
    key: id,
    row,
    label,
    d: projected.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`).join(''),
    at: centre ? project(centre) : [(x1 + x2) / 2, (y1 + y2) / 2],
    box: [x1, y1, x2 - x1, y2 - y1],
    rings: projected,
  };
}

const frame = (shapes: Shape[]): Box => {
  const x = Math.min(...shapes.map((s) => s.box[0]));
  const y = Math.min(...shapes.map((s) => s.box[1]));
  const w = Math.max(...shapes.map((s) => s.box[0] + s.box[2])) - x;
  const h = Math.max(...shapes.map((s) => s.box[1] + s.box[3])) - y;
  const pad = Math.max(w, h) * 0.04;
  return [x - pad, y - pad, w + pad * 2, h + pad * 2];
};

interface ExplorerProps {
  /** Area chosen in the page filters; the map opens it. */
  districtId?: string;
  dsId?: string;
  /** Completion rate by area id, for the areas listed in the page breakdown. */
  rates: Map<string, number>;
  /** Changes when the page's Refresh button is pressed, to reload the counts. */
  refreshKey?: number;
}

export default function SriLankaExplorer({ districtId, dsId, rates, refreshKey }: ExplorerProps) {
  const [mode, setMode] = useState<'map' | 'regions'>('map');
  const { language, t } = useLanguage();
  const { user } = useAuth();
  const national = ['super_admin', 'admin', 'cg'].includes(user?.role ?? '');
  const lang = language as 'en' | 'si' | 'ta';
  const text = TEXT[lang] ?? TEXT.en;
  const [country, setCountry] = useState<District[] | null>(null);
  // What is on screen. It is replaced only once the next level is fully loaded, so nothing blanks in between.
  const [ready, setReady] = useState<(MapData & { gn: Boundary[] }) | null>(null);
  const [failed, setFailed] = useState(false);
  // Kept apart so that counts arriving later don't clear an outline error.
  const [outlineFailed, setOutlineFailed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const boxRef = useRef<Box | null>(null);
  // The level on screen, plus the one it replaced, which fades out underneath.
  const [layer, setLayer] = useState<{ id: string; shapes: Shape[]; old: Shape[]; oldId: string }>({ id: '', shapes: [], old: [], oldId: '' });
  const timer = useRef(0);
  const turn = useRef(0);
  const hoverTimer = useRef(0);
  const cache = useRef(new Map<string, { at: number; data: Promise<MapData & { gn: Boundary[] }> }>());
  const files = useRef(new Map<string, Promise<Boundary[]>>());
  const district = ready?.district ?? null;
  const ds = ready?.ds ?? null;

  /** One level's counts and outlines. Kept for a minute, and reused while still in flight. */
  const load = useCallback((parent: Parent = {}) => {
    const id = JSON.stringify(parent);
    const hit = cache.current.get(id);
    if (hit && Date.now() - hit.at < 60_000) return hit.data;
    const data = api.getMapCounts(parent).then(async (counts) => {
      let gn: Boundary[] = [];
      if (counts.district) {
        const url = districtFile(key(counts.district.en));
        // Boundary files are large: fetch them as soon as a district opens, ahead of the GN click.
        const file = files.current.get(url)
          ?? fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error())));
        files.current.set(url, file);
        file.catch(() => files.current.delete(url));
        if (counts.ds) gn = await file.catch(() => []);
      }
      return { ...counts, gn };
    });
    cache.current.set(id, { at: Date.now(), data });
    data.catch(() => cache.current.delete(id));
    return data;
  }, []);

  /** Glides the camera from wherever it is now, so a new target never makes it jump. */
  const tween = useCallback((to: Box) => {
    cancelAnimationFrame(timer.current);
    const from = boxRef.current;
    const still = !from || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const step = (now: number) => {
      const p = still ? 1 : Math.max(0, Math.min(1, (now - start) / 700));
      const eased = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
      const next = (from ? from.map((v, i) => v + (to[i] - v) * eased) : to) as Box;
      boxRef.current = next;
      setBox(next);
      if (p < 1) timer.current = requestAnimationFrame(step);
    };
    timer.current = requestAnimationFrame(step);
  }, []);

  /** Switches level as soon as its data is ready. A later click wins. */
  const show = useCallback((parent: Parent) => {
    const mine = ++turn.current;
    load(parent)
      .then((data) => {
        if (mine !== turn.current) return;
        setFailed(false);
        setHover(null);
        setReady(data);
      })
      .catch(() => {
        if (mine !== turn.current) return;
        setFailed(true);
      });
  }, [load]);

  useEffect(() => {
    fetch('/geo/country.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then(setCountry)
      .catch(() => setOutlineFailed(true));
    return () => {
      cancelAnimationFrame(timer.current);
      clearTimeout(hoverTimer.current);
    };
  }, []);

  useEffect(() => {
    if (user?.id) show(dsId ? { dsId } : districtId ? { districtId } : {});
  }, [user?.id, districtId, dsId, show]);

  const seenRefresh = useRef(refreshKey);
  useEffect(() => {
    if (seenRefresh.current === refreshKey) return;
    seenRefresh.current = refreshKey;
    cache.current.clear();
    // Reload the level on screen, which may be deeper than the page filters.
    show(ds ? { dsId: ds.id } : district ? { districtId: district.id } : {});
  }, [refreshKey, ds, district, show]);

  const name = (row: MapArea) => (row.code ? `${row.code} ${row.en}` : row[lang] || row.en);

  const shapes = useMemo(() => {
    if (!ready || !country) return [];
    const label = (row: MapArea | undefined, fallback: string) => (row ? row[lang] || row.en : fallback);
    const outlines = (list: Outline[]) => {
      const rows = linkByName(list.map((o) => o.name), ready.areas, (r) => [r.en]);
      return list.map((o, i) => shape(o.name, o.r, rows.get(i), label(rows.get(i), o.name), o.c));
    };
    if (!district) return outlines(country);
    const outline = country.find((o) => key(o.name) === key(district.en));
    if (!ds) return outlines(outline?.ds ?? []);
    const mapDs = [...new Set(ready.gn.map((b) => b.d))];
    const dsIndex = [...linkByName(mapDs, [ds], (d) => [d.en]).keys()][0];
    const inDs = ready.gn.filter((b) => b.d === mapDs[dsIndex]);
    const rows = linkByName(inDs.map((b) => b.n), ready.areas, (r) => [r.en]);
    // A CDC secretary only gets their own GN division, so only that outline is drawn.
    const own = user?.role === 'cdc_secretary';
    return inDs.flatMap((b, i) => {
      const row = rows.get(i);
      return own && !row ? [] : [shape(`${b.n}-${i}`, b.r, row, label(row, b.n))];
    });
  }, [ready, country, district, ds, lang, user?.role]);

  /** Areas in the list that no outline could be paired with. */
  const offMap = useMemo(() => {
    if (!ready || !country) return [];
    const drawn = new Set(shapes.map((s) => s.row?.id));
    return (ready?.areas ?? []).filter((r) => !drawn.has(r.id));
  }, [ready, country, shapes]);

  const view = useMemo(() => (shapes.length ? frame(shapes) : null), [shapes]);
  const id = `${district?.id ?? ''}/${ds?.id ?? ''}`;

  useLayoutEffect(() => {
    // A level without outlines still replaces the old map, so it can't be clicked by mistake.
    setLayer((prev) => (prev.id === id
      ? { ...prev, shapes }
      : { id, shapes, old: prev.shapes, oldId: prev.id }));
    if (view) tween(view);
  }, [id, shapes, view, tween]);
  const max = Math.max(1, ...(ready?.areas.map((r) => r.count) ?? []));
  const total = ready?.areas.reduce((sum, r) => sum + r.count, 0) ?? 0;

  const people = useMemo(
    () => layer.shapes.map((s) => ({ key: s.row?.id ?? s.key, rings: s.rings, at: s.at, box: s.box, count: s.row?.count ?? null })),
    [layer.shapes],
  );

  const go = (parent: Parent) => show(parent);

  const childOf = (row: MapArea): Parent => (district ? { dsId: row.id } : { districtId: row.id });

  /** Starts loading while the pointer rests on an area, so the click is usually instant. */
  const enter = (row: MapArea | undefined) => {
    setHover(row?.id ?? null);
    clearTimeout(hoverTimer.current);
    if (row && !ds) hoverTimer.current = window.setTimeout(() => void load(childOf(row)).catch(() => { }), 120);
  };

  const leave = () => {
    setHover(null);
    clearTimeout(hoverTimer.current);
  };

  /** Starts zooming at once, while the divisions load. */
  const open = (row: MapArea | undefined) => {
    if (!row || ds) return;
    const target = layer.shapes.find((s) => s.row?.id === row.id);
    if (target) tween(frame([target]));
    show(childOf(row));
  };

  /** One level up, if this role has one. */
  const up = ds && (national || user?.role === 'dc')
    ? () => go(national && district ? { districtId: district.id } : {})
    : district && !ds && national ? () => go({}) : null;

  /** Magnifies around the centre. Zooming out past the whole level goes up a level. */
  const magnify = (factor: number) => {
    const now = boxRef.current;
    if (!now || !view) return;
    const width = now[2] * factor;
    if (width >= view[2] * 1.01) {
      if (now[2] < view[2] * 0.99) tween(view);
      else up?.();
      return;
    }
    const k = Math.max(width, view[2] / 16) / now[2];
    tween([now[0] + (now[2] * (1 - k)) / 2, now[1] + (now[3] * (1 - k)) / 2, now[2] * k, now[3] * k]);
  };

  const rateText = (row: MapArea) => {
    const rate = rates.get(row.id);
    return rate === undefined ? `${row.count.toLocaleString()} ${t('progress.clients_surveyed')}` : `${rate.toFixed(1)}% ${t('progress.complete')}`;
  };
  // The hovered area, or else the one furthest ahead.
  const leader = [...layer.shapes].filter((s) => s.row && (rates.get(s.row.id) ?? 0) > 0)
    .sort((a, b) => rates.get(b.row!.id)! - rates.get(a.row!.id)!)[0];
  const tip = layer.shapes.find((s) => s.row && s.row.id === hover) ?? leader;

  // Follows the camera, so labels keep the same size on screen while it moves.
  const font = box ? Math.max(box[2], box[3]) * 0.018 : 0;

  return (
    <section className="dash-card sl-map">
      <div className="dash-card-head">
        <h2 className="cp-title"><MapPin size={18} />{t('progress.map_title')}</h2>
        <div className="cp-toggle" role="group">
          {(['map', 'regions'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{t(`progress.map_${m}`)}</button>
          ))}
        </div>
      </div>
      {district && <nav className="row">
        {national && <button type="button" className="btn-secondary" onClick={() => go({})}>{text.all}</button>}
        {district && (national || user?.role === 'dc') && (
          <button type="button" className="btn-secondary" onClick={() => go(national ? { districtId: district.id } : {})}>{name(district)}</button>
        )}
        {ds && <span>› {name(ds)}</span>}
      </nav>}
      {(failed || outlineFailed || (ready && country && !shapes.length)) && <p role="alert" className="notice notice-error">{text.error}</p>}
      {!failed && !outlineFailed && (!ready || !country) && <p>{text.loading}</p>}
      {ready && country && (
        <div className="sl-body">
          {mode === 'map' && box && (
            <div className="sl-stage">
              <svg viewBox={box.join(' ')} className="sl-svg" aria-label={text.title}>
                {layer.old.length > 0 && (
                  <g key={`old-${layer.oldId}`} className="sl-old">
                    {layer.old.map((s) => <path key={s.key} d={s.d} className="sl-area" style={{ fillOpacity: 0.2 }} vectorEffect="non-scaling-stroke" />)}
                  </g>
                )}
                <g key={`now-${layer.id}`} className="sl-now">
                  {layer.shapes.map((s) => (
                    <path
                      key={s.key}
                      d={s.d}
                      className={`sl-area${s.row && s.row.id === hover ? ' is-hover' : ''}${ds ? '' : ' is-link'}${s.row && ((rates.get(s.row.id) ?? 0) > 0 || s.row.count > 0) ? '' : ' is-empty'}`}
                      style={{ fillOpacity: s.row && ((rates.get(s.row.id) ?? 0) > 0 || s.row.count > 0) ? 0.5 + 0.45 * Math.sqrt(s.row.count / max) : 1 }}
                      vectorEffect="non-scaling-stroke"
                      onClick={() => open(s.row)}
                      onPointerEnter={() => enter(s.row)}
                      onPointerLeave={leave}
                    >
                      <title>{`${s.label}: ${s.row ? s.row.count.toLocaleString() : '–'}`}</title>
                    </path>
                  ))}
                </g>
                {district && <MapPeople key={`people-${layer.id}`} areas={people} max={max} size={font} showAll={false} hover={hover} />}
                <g key={`names-${layer.id}`} className="sl-names">
                  {layer.shapes.map((s) => (!district || s.box[2] > font * 3 || s.row?.id === hover) && (
                    <text key={s.key} x={s.at[0]} y={s.at[1]} fontSize={font} className="sl-label">
                      {s.label}
                    </text>
                  ))}
                </g>
                {tip?.row && (
                  <g className="sl-tip" transform={`translate(${tip.at[0] + font} ${tip.at[1] + font * 0.6})`}>
                    <rect width={font * 0.62 * Math.max(tip.label.length, rateText(tip.row).length) + font} height={font * 3} rx={font * 0.4} />
                    <text x={font * 0.6} y={font * 1.25} fontSize={font} fontWeight={700}>{tip.label}</text>
                    <text x={font * 0.6} y={font * 2.45} fontSize={font * 0.9}>{rateText(tip.row)}</text>
                  </g>
                )}
              </svg>
              <div className="sl-zoom">
                <button type="button" aria-label="Zoom in" onClick={() => magnify(0.65)}>+</button>
                <button type="button" aria-label="Zoom out" onClick={() => magnify(1 / 0.65)}>−</button>
                <button type="button" aria-label={t('progress.map_reset')} onClick={() => view && tween(view)}><Crosshair size={16} /></button>
              </div>
            </div>
          )}
          {mode === 'regions' && <ul className="sl-list">
            {[...ready.areas].sort((a, b) => b.count - a.count).map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => open(row)} onPointerEnter={() => enter(row)} onPointerLeave={leave}>
                  <span>{name(row)}</span>
                  <strong>{rateText(row)}</strong>
                </button>
              </li>
            ))}
          </ul>}
        </div>
      )}
      {offMap.length > 0 && (
        <p className="dash-note">{t('redeploy.unmatched')}: {offMap.map(name).join(', ')}</p>
      )}
      {!ds && <p className="page-intro">{text.hint}</p>}
      {district && <small>{text.figures}</small>}
      <small>OCHA COD-AB, Survey Department of Sri Lanka (CC BY 3.0 IGO)</small>
    </section>
  );
}
