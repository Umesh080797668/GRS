'use client';

import { useMemo } from 'react';

type Point = [number, number];
export type PeopleArea = { key: string; rings: Point[][]; at: Point; box: [number, number, number, number]; count: number | null };

const MAX_FIGURES = 14;

/** Even-odd test across all rings, so islands and holes are handled. */
function inside([x, y]: Point, rings: Point[][]) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
  }
  return hit;
}

/** Evenly spread, repeatable spots inside an area, so figures stay put between renders. */
function spots({ rings, box: [x, y, w, h] }: PeopleArea, wanted: number): Point[] {
  const found: Point[] = [];
  for (let i = 1; found.length < wanted && i <= 300; i++) {
    const point: Point = [x + w * ((i * 0.7548776662) % 1), y + h * ((i * 0.5698402909) % 1)];
    if (inside(point, rings)) found.push(point);
  }
  // Painted back to front, so nearer figures overlap farther ones.
  return found.sort((a, b) => a[1] - b[1]);
}

/**
 * Red figures and a count bubble for each area. The number of figures grows with the count but
 * is not one per person, and their positions are not where people were surveyed.
 */
export default function MapPeople({ areas, max, size, showAll, hover }: {
  areas: PeopleArea[];
  max: number;
  /** Label font size in map units, so everything keeps its on-screen size while zooming. */
  size: number;
  showAll: boolean;
  hover: string | null;
}) {
  const placed = useMemo(
    () => areas.map((area) => ({
      area,
      figures: area.count ? spots(area, Math.max(1, Math.round(Math.sqrt(area.count / max) * MAX_FIGURES))) : [],
    })),
    [areas, max],
  );
  const roomy = (a: PeopleArea) => showAll || a.box[2] > size * 3 || a.key === hover;

  return (
    <g className="sl-people" aria-hidden="true">
      <defs>
        <radialGradient id="sl-head" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffb4ab" />
          <stop offset=".45" stopColor="#ef4444" />
          <stop offset="1" stopColor="#991b1b" />
        </radialGradient>
        <linearGradient id="sl-body-shade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f87171" />
          <stop offset=".45" stopColor="#dc2626" />
          <stop offset="1" stopColor="#7f1d1d" />
        </linearGradient>
        {/* Drawn with the feet at 0,0 and about 2 units tall */}
        <g id="sl-person">
          <ellipse cx=".25" cy="0" rx=".65" ry=".22" fill="#000" opacity=".25" />
          <path d="M-.5-.1V-.75Q-.5-1.25 0-1.25T.5-.75V-.1Q0 .12-.5-.1Z" fill="url(#sl-body-shade)" />
          <circle cy="-1.62" r=".4" fill="url(#sl-head)" />
        </g>
      </defs>
      {placed.map(({ area, figures }) => roomy(area) && figures.map(([x, y], i) => (
        <use key={`${area.key}-${i}`} href="#sl-person" transform={`translate(${x} ${y}) scale(${size * 0.68})`} />
      )))}
      {/* Bubbles come last so no figure covers a number */}
      {placed.map(({ area }) => {
        if (!area.count || !roomy(area)) return null;
        const text = area.count.toLocaleString();
        const width = (text.length * 0.62 + 1) * size;
        return (
          <g key={area.key} transform={`translate(${area.at[0]} ${area.at[1] - size * 1.1})`}>
            <g className="sl-pop">
              <path
                d={`M${-width / 2},${-size * 1.5}h${width}v${size * 1.35}H${size * 0.3}L0,${size * 0.25}L${-size * 0.3},${-size * 0.15}H${-width / 2}Z`}
                className="sl-pop-box"
                vectorEffect="non-scaling-stroke"
              />
              <text y={-size * 0.48} fontSize={size} className="sl-pop-text">{text}</text>
            </g>
          </g>
        );
      })}
    </g>
  );
}
