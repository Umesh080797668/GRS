#!/usr/bin/env python3
"""Builds public/geo/country.json (district and DS outlines) from the per-district GN files. Needs: pip install shapely"""
import json, pathlib
from shapely.geometry import Polygon, MultiPolygon
from shapely.ops import unary_union

GEO = pathlib.Path(__file__).resolve().parent.parent / 'apps/dashboard/public/geo'
NAMES = ['Ampara','Anuradhapura','Badulla','Batticaloa','Colombo','Galle','Gampaha','Hambantota','Jaffna','Kalutara','Kandy','Kegalle','Kilinochchi','Kurunegala','Mannar','Matale','Matara','Monaragala','Mullaitivu','Nuwara Eliya','Polonnaruwa','Puttalam','Ratnapura','Trincomalee','Vavuniya']

def outline(polys, tolerance):
    # A tiny buffer closes the slivers left by simplifying neighbours separately.
    g = unary_union([p.buffer(0.0004) for p in polys]).buffer(-0.0004).simplify(tolerance)
    parts = list(g.geoms) if isinstance(g, MultiPolygon) else [g]
    parts = [p for p in parts if p.area > 2e-6] or parts
    main = max(parts, key=lambda p: p.area)
    c = main.representative_point()
    return {'c': [round(c.x, 4), round(c.y, 4)], 'r': [[[round(x, 4), round(y, 4)] for x, y in p.exterior.coords] for p in parts]}

out = []
for name in NAMES:
    file = GEO / (''.join(ch for ch in name.lower() if ch.isalpha()) + '.json')
    if not file.exists():
        raise SystemExit(f'Missing {file}')
    groups = {}
    for area in json.loads(file.read_text()):
        for ring in area['r']:
            if len(ring) >= 4:
                groups.setdefault(area['d'], []).append(Polygon(ring).buffer(0))
    ds = [{'name': k, **outline(v, 0.001)} for k, v in sorted(groups.items())]
    out.append({'name': name, **outline([p for v in groups.values() for p in v], 0.003), 'ds': ds})
(GEO / 'country.json').write_text(json.dumps(out, separators=(',', ':')))
print(len(out), 'districts', sum(len(d['ds']) for d in out), 'DS divisions')
