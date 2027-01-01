'use client';

import React from 'react';

/** Small dependency-free SVG charts for the SDA report (print / PDF friendly). */

export const CHART_COLORS = ['#0f766e', '#2563eb', '#d97706', '#7c3aed', '#dc2626', '#0891b2', '#65a30d', '#be185d'];

export interface Series {
  name: string;
  values: number[];
  color?: string;
}

const AXIS = '#94a3b8';
const TEXT = '#334155';

function niceMax(max: number): number {
  if (max <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(max)));
  const n = max / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

export function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 11, color: TEXT, marginTop: 6 }}>
      {items.map((i) => (
        <span key={i.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: i.color, display: 'inline-block' }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Grouped vertical bars: one group per label, one bar per series. */
export function BarChart({ title, labels, series, height = 220 }: { title: string; labels: string[]; series: Series[]; height?: number }) {
  const W = 640;
  const padL = 40;
  const padR = 10;
  const padT = 14;
  const padB = 38;
  const innerW = W - padL - padR;
  const innerH = height - padT - padB;
  const colored = series.map((s, i) => ({ ...s, color: s.color ?? CHART_COLORS[i % CHART_COLORS.length] }));
  const max = niceMax(Math.max(0, ...colored.flatMap((s) => s.values)));
  const groupW = innerW / Math.max(labels.length, 1);
  const barW = Math.min(26, (groupW * 0.8) / Math.max(colored.length, 1));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f * 100) / 100);
  const showValues = labels.length * colored.length <= 26;
  // Wider groups have room for more of each name.
  const labelChars = Math.max(9, Math.floor(groupW / 5.5));

  return (
    <figure style={{ margin: 0, breakInside: 'avoid' }}>
      <figcaption style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" aria-label={title} style={{ maxHeight: height * 1.4 }}>
        <title>{title}</title>
        {ticks.map((tk) => {
          const y = padT + innerH - (tk / max) * innerH;
          return (
            <g key={tk}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={padL - 6} y={y + 3} fontSize={9} textAnchor="end" fill={TEXT}>{tk}</text>
            </g>
          );
        })}
        <line x1={padL} x2={W - padR} y1={padT + innerH} y2={padT + innerH} stroke={AXIS} />
        {labels.map((label, gi) => {
          const gx = padL + gi * groupW + (groupW - barW * colored.length) / 2;
          return (
            <g key={label + gi}>
              {colored.map((s, si) => {
                const v = s.values[gi] ?? 0;
                const h = (v / max) * innerH;
                const x = gx + si * barW;
                const y = padT + innerH - h;
                return (
                  <g key={s.name}>
                    <rect x={x} y={y} width={barW - 2} height={Math.max(h, 0)} fill={s.color} rx={2}>
                      <title>{`${s.name} — ${label}: ${v}`}</title>
                    </rect>
                    {showValues && v > 0 && (
                      <text x={x + (barW - 2) / 2} y={y - 3} fontSize={8} textAnchor="middle" fill={TEXT}>{v}</text>
                    )}
                  </g>
                );
              })}
              <text x={padL + gi * groupW + groupW / 2} y={padT + innerH + 14} fontSize={9} textAnchor="middle" fill={TEXT}>
                {label.length > labelChars ? `${label.slice(0, labelChars - 1)}…` : label}
              </text>
            </g>
          );
        })}
      </svg>
      {colored.length > 1 && <Legend items={colored.map((s) => ({ label: s.name, color: s.color! }))} />}
    </figure>
  );
}

/** Horizontal bars with value labels — good for long category names. */
export function HBarChart({ title, items, color = CHART_COLORS[0] }: { title: string; items: Array<{ label: string; value: number }>; color?: string }) {
  const rowH = 22;
  const W = 640;
  const labelW = 230;
  const padR = 40;
  const H = Math.max(items.length, 1) * rowH + 8;
  const max = niceMax(Math.max(0, ...items.map((i) => i.value)));
  return (
    <figure style={{ margin: 0, breakInside: 'avoid' }}>
      <figcaption style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={title}>
        <title>{title}</title>
        {items.map((it, i) => {
          const y = 4 + i * rowH;
          const w = ((W - labelW - padR) * it.value) / max;
          return (
            <g key={it.label + i}>
              <text x={labelW - 8} y={y + 14} fontSize={10} textAnchor="end" fill={TEXT}>
                {it.label.length > 38 ? `${it.label.slice(0, 37)}…` : it.label}
              </text>
              <rect x={labelW} y={y + 3} width={Math.max(w, 0)} height={rowH - 8} fill={color} rx={2}>
                <title>{`${it.label}: ${it.value}`}</title>
              </rect>
              <text x={labelW + Math.max(w, 0) + 5} y={y + 14} fontSize={10} fill={TEXT}>{it.value}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Donut with legend (values + share). */
export function DonutChart({ title, items }: { title: string; items: Array<{ label: string; value: number }> }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  const R = 60;
  const r = 36;
  const cx = 70;
  const cy = 70;
  let angle = -Math.PI / 2;
  const slices = items.map((it, i) => {
    const frac = total ? it.value / total : 0;
    const start = angle;
    const end = angle + frac * Math.PI * 2;
    angle = end;
    const large = end - start > Math.PI ? 1 : 0;
    const p = (a: number, rad: number) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    const [x1, y1] = p(start, R);
    const [x2, y2] = p(end, R);
    const [x3, y3] = p(end, r);
    const [x4, y4] = p(start, r);
    // A full circle cannot be drawn as one arc
    const d =
      frac >= 0.9999
        ? `M ${cx - R} ${cy} A ${R} ${R} 0 1 1 ${cx + R} ${cy} A ${R} ${R} 0 1 1 ${cx - R} ${cy} M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`
        : `M ${x1} ${y1} A ${R} ${R} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${r} ${r} 0 ${large} 0 ${x4} ${y4} Z`;
    return { d, color: CHART_COLORS[i % CHART_COLORS.length], ...it, frac };
  });
  return (
    <figure style={{ margin: 0, breakInside: 'avoid' }}>
      <figcaption style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>{title}</figcaption>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <svg viewBox="0 0 140 140" width={140} height={140} role="img" aria-label={title}>
          <title>{title}</title>
          {total === 0 ? (
            <circle cx={cx} cy={cy} r={(R + r) / 2} fill="none" stroke="#e2e8f0" strokeWidth={R - r} />
          ) : (
            slices.filter((s) => s.value > 0).map((s) => (
              <path key={s.label} d={s.d} fill={s.color} fillRule="evenodd">
                <title>{`${s.label}: ${s.value}`}</title>
              </path>
            ))
          )}
          <text x={cx} y={cy + 4} fontSize={13} fontWeight={700} textAnchor="middle" fill="#0f172a">{total}</text>
        </svg>
        <div style={{ fontSize: 11, color: TEXT, display: 'grid', gap: 3 }}>
          {slices.map((s) => (
            <span key={s.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: s.color, display: 'inline-block' }} />
              {s.label}: <strong>{s.value}</strong>{total ? ` (${Math.round(s.frac * 100)}%)` : ''}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}
