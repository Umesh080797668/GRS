// Builds apps/dashboard/public/geo/*.json from the OCHA COD-AB GeoJSON files.
// Usage: node scripts/build_gn_map.cjs adm2.geojson adm3.geojson adm4.geojson
const fs = require('fs');
const path = require('path');

const [adm2, adm3, adm4] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')).features);
if (!adm4) throw new Error('Pass the adm2, adm3 and adm4 GeoJSON files');
const out = path.join(__dirname, '..', 'apps', 'dashboard', 'public', 'geo');
const TOLERANCE = 0.0002; // degrees, about 22 m

function simplify(points) {
  if (points.length < 5) return points;
  const keep = new Set([0, points.length - 1]);
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const dx = points[b][0] - ax;
    const dy = points[b][1] - ay;
    let max = 0;
    let at = 0;
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const t = dx || dy ? Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > max) [max, at] = [d, i];
    }
    if (max > TOLERANCE) {
      keep.add(at);
      stack.push([a, at], [at, b]);
    }
  }
  const result = [...keep].sort((x, y) => x - y).map((i) => points[i]);
  return result.length >= 4 ? result : points;
}

const names = new Map([...adm2, ...adm3].map((f) => [f.properties.pcode, f.properties]));
const districts = new Map();
for (const { properties: p, geometry: g } of adm4) {
  const ds = names.get(p.parent_pcode);
  const district = ds && names.get(ds.parent_pcode);
  if (!district) throw new Error(`No parent for ${p.pcode}`);
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const rings = polygons
    .flat()
    .map((ring) => simplify(ring).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]));
  const districtName = district.name_en.replace(/\s+District$/i, '');
  if (!districts.has(districtName)) districts.set(districtName, []);
  // `c` is the GN code the dashboard matches on (GnDivision.gnCode).
  districts.get(districtName).push({ d: ds.name_en, n: p.name_en, c: p.pcode, r: rings });
}

fs.mkdirSync(out, { recursive: true });
for (const [name, areas] of districts) {
  fs.writeFileSync(path.join(out, `${name.toLowerCase().replace(/[^a-z]/g, '')}.json`), JSON.stringify(areas));
}
fs.writeFileSync(
  path.join(out, 'NOTICE.txt'),
  'Boundaries: OCHA COD-AB Sri Lanka (source: Survey Department of Sri Lanka), CC BY 3.0 IGO.\n' +
  'https://data.humdata.org/dataset/cod-ab-lka\nSimplified and split by district for this dashboard.\n',
);
console.log(`${districts.size} districts, ${adm4.length} GN divisions`);
