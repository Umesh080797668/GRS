'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { api, type MapArea, type MapData } from '../lib/api';
import { type Boundary, districtFile, normalise } from '../lib/gn-map';

type Point = [number, number];
type Outline = { name: string; c: Point; r: Point[][] };
type District = Outline & { ds: Outline[] };
type Box = [number, number, number, number];
type Shape = { key: string; row?: MapArea; label: string; d: string; at: Point; box: Box };

const TEXT = {
  en: { title: 'People surveyed', all: 'Sri Lanka', total: 'Total', hint: 'Select an area to open it.', error: 'The map could not be loaded.', loading: 'Loading map…' },
  si: { title: 'සමීක්ෂණය කළ ජනගහනය', all: 'ශ්‍රී ලංකාව', total: 'එකතුව', hint: 'විවෘත කිරීමට ප්‍රදේශයක් තෝරන්න.', error: 'සිතියම පූරණය කළ නොහැකි විය.', loading: 'සිතියම පූරණය වෙමින්…' },
  ta: { title: 'கணக்கெடுக்கப்பட்ட மக்கள்', all: 'இலங்கை', total: 'மொத்தம்', hint: 'திறக்க ஒரு பகுதியைத் தேர்ந்தெடுக்கவும்.', error: 'வரைபடத்தை ஏற்ற முடியவில்லை.', loading: 'வரைபடம் ஏற்றப்படுகிறது…' },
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

export default function SriLankaExplorer() {
  const { language } = useLanguage();
  const { user } = useAuth();
  const national = ['super_admin', 'admin', 'cg'].includes(user?.role ?? '');
  const lang = language as 'en' | 'si' | 'ta';
  const text = TEXT[lang] ?? TEXT.en;
  const [country, setCountry] = useState<District[] | null>(null);
  // What the user opened. The server decides where each role actually starts.
  const [pickedDistrict, setDistrict] = useState<MapArea | null>(null);
  const [pickedDs, setDs] = useState<MapArea | null>(null);
  const [loaded, setLoaded] = useState<(MapData & { level: string; gn: Boundary[] }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [zoom, setZoom] = useState<Box | null>(null);
  const timer = useRef(0);
  const level = `${pickedDistrict?.id ?? ''}/${pickedDs?.id ?? ''}`;

  useEffect(() => {
    fetch('/geo/country.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then(setCountry)
      .catch(() => setFailed(true));
    return () => cancelAnimationFrame(timer.current);
  }, []);

  useEffect(() => {
    let live = true;
    setFailed(false);
    api.getMapCounts(pickedDs ? { dsId: pickedDs.id } : pickedDistrict ? { districtId: pickedDistrict.id } : {})
      .then(async (data) => {
        const gn: Boundary[] = data.ds && data.district
          ? await fetch(districtFile(key(data.district.en))).then((r) => (r.ok ? r.json() : [])).catch(() => [])
          : [];
        if (live) setLoaded({ level, ...data, gn });
      })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [level, pickedDistrict, pickedDs]);

  const ready = loaded?.level === level ? loaded : null;
  const district = ready?.district ?? null;
  const ds = ready?.ds ?? null;
  const name = (row: MapArea) => (row.code ? `${row.code} ${row.en}` : row[lang] || row.en);

  const shapes = useMemo(() => {
    if (!ready || !country) return [];
    const byName = new Map<string, MapArea>(ready.areas.map((r) => [key(r.en), r]));
    const label = (row: MapArea | undefined, fallback: string) => (row ? row[lang] || row.en : fallback);
    if (!district) return country.map((o) => shape(o.name, o.r, byName.get(key(o.name)), label(byName.get(key(o.name)), o.name), o.c));
    const outline = country.find((o) => key(o.name) === key(district.en));
    if (!ds) return (outline?.ds ?? []).map((o) => shape(o.name, o.r, byName.get(key(o.name)), label(byName.get(key(o.name)), o.name), o.c));
    // A CDC secretary only gets their own GN division, so only that outline is drawn.
    const own = user?.role === 'cdc_secretary';
    return ready.gn
      .filter((b) => key(b.d) === key(ds.en) && (!own || byName.has(key(b.n))))
      .map((b, i) => shape(`${b.n}-${i}`, b.r, byName.get(key(b.n)), b.n));
  }, [ready, country, district, ds, lang, user?.role]);

  const view = useMemo(() => (shapes.length ? frame(shapes) : null), [shapes]);
  const box = zoom ?? view;
  const max = Math.max(1, ...(ready?.areas.map((r) => r.count) ?? []));
  const total = ready?.areas.reduce((sum, r) => sum + r.count, 0) ?? 0;

  const go = (nextDistrict: MapArea | null, nextDs: MapArea | null) => {
    cancelAnimationFrame(timer.current);
    setZoom(null);
    setHover(null);
    setDistrict(nextDistrict);
    setDs(nextDs);
  };

  /** Zooms into the chosen area, then opens its divisions. */
  const open = (row: MapArea | undefined) => {
    if (!row || ds) return;
    const next = () => (district ? go(district, row) : go(row, null));
    const target = shapes.find((s) => s.row?.id === row.id);
    if (!target || !view || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return next();
    cancelAnimationFrame(timer.current);
    const end = frame([target]);
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 550);
      const eased = 1 - (1 - p) ** 3;
      setZoom(view.map((v, i) => v + (end[i] - v) * eased) as Box);
      if (p < 1) timer.current = requestAnimationFrame(step);
      else next();
    };
    timer.current = requestAnimationFrame(step);
  };

  const font = view ? Math.max(view[2], view[3]) * 0.018 : 0;

  return (
    <section className="section-card sl-map">
      <div className="row row-between">
        <h2 className="section-title">{text.title}</h2>
        <strong>{text.total}: {ready ? total.toLocaleString() : '…'}</strong>
      </div>
      <nav className="row">
        {national && <button type="button" className="btn-secondary" onClick={() => go(null, null)}>{text.all}</button>}
        {district && (national || user?.role === 'dc') && (
          <button type="button" className="btn-secondary" onClick={() => go(national ? district : null, null)}>{name(district)}</button>
        )}
        {ds && <span>› {name(ds)}</span>}
      </nav>
      {failed && <p role="alert" className="notice notice-error">{text.error}</p>}
      {!failed && (!ready || !country) && <p>{text.loading}</p>}
      {ready && country && (
        <div className="sl-body">
          {box && (
            <svg key={level} viewBox={box.join(' ')} className="sl-svg" aria-label={text.title}>
              {shapes.map((s, i) => (
                <path
                  key={s.key}
                  d={s.d}
                  className={`sl-area${s.row && s.row.id === hover ? ' is-hover' : ''}${ds ? '' : ' is-link'}`}
                  style={{ fillOpacity: 0.15 + 0.75 * Math.sqrt((s.row?.count ?? 0) / max), animationDelay: `${Math.min(i * 18, 600)}ms` }}
                  vectorEffect="non-scaling-stroke"
                  onClick={() => open(s.row)}
                  onPointerEnter={() => setHover(s.row?.id ?? null)}
                  onPointerLeave={() => setHover(null)}
                >
                  <title>{`${s.label}: ${s.row ? s.row.count.toLocaleString() : '–'}`}</title>
                </path>
              ))}
              {!zoom && shapes.map((s) => (!district || s.box[2] > font * 3 || s.row?.id === hover) && (
                <text key={s.key} x={s.at[0]} y={s.at[1]} fontSize={font} className="sl-label">
                  {s.label}
                  <tspan x={s.at[0]} dy="1.1em">{s.row ? s.row.count.toLocaleString() : '–'}</tspan>
                </text>
              ))}
            </svg>
          )}
          <ul className="sl-list">
            {[...ready.areas].sort((a, b) => b.count - a.count).map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => open(row)} onPointerEnter={() => setHover(row.id)} onPointerLeave={() => setHover(null)}>
                  <span>{name(row)}</span>
                  <strong>{row.count.toLocaleString()}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!ds && <p className="page-intro">{text.hint}</p>}
      <small>OCHA COD-AB, Survey Department of Sri Lanka (CC BY 3.0 IGO)</small>
    </section>
  );
}
