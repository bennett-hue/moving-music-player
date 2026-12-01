#!/usr/bin/env node
// Build the sharp land and the country lines for the Atlas map (atlas-map.html).
//
// Bennett, Dec 1, 2026: let the map zoom in to 4.25, 8 times closer than 1.25. Past 1.25 the
// base picture goes soft, so the map draws the land from Natural Earth instead. Country lines
// come back on the full-size map as thin lines drawn over the picture, never into it.
//
// Sources, all public domain (Natural Earth) or ISC (the packages):
//   world-atlas@2.0.2  land-50m.json       the land (Natural Earth 4.1.0, 1:50m)
//   world-atlas@2.0.2  countries-50m.json  the borders: topojson.mesh(world,
//                                          world.objects.countries, (a, b) => a !== b), so only
//                                          borders two countries share are drawn, not coasts
//   natural-earth-vector v4.1.0 geojson/ne_50m_lakes.geojson
//                                          the lakes: land-50m.json fills the Great Lakes,
//                                          Victoria and Baikal in as land, and the picture has them
//
// Outputs, read by atlas-map.html:
//   basemap/land.json     {lon0, q, land: [ring, ...], lakes: [ring, ...]}
//   basemap/borders.json  {lon0, q, lines: [line, ...]}
// A ring or a line is a flat list of whole numbers: the first point, then each step from the
// point before, as [x, y, dx, dy, ...]. x is degrees east of the map's middle meridian (LAM0 in
// atlas-map.html), -180 to 180, times q; y is latitude times q. The map's seam is where x is
// -180 or 180: lines break there and land is cut there, so nothing draws across the map.
// The page turns each point back into latitude and longitude and draws it through project().
//
// Usage:
//   mkdir -p /tmp/mapdata && cd /tmp/mapdata
//   npm install world-atlas@2.0.2 topojson-client@3.1.0 d3-geo@3.1.2
//   curl -sLo ne_50m_lakes.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v4.1.0/geojson/ne_50m_lakes.geojson
//   node scripts/build_map_lines.mjs /tmp/mapdata
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL, fileURLToPath } from 'url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEPS = path.resolve(process.argv[2] || '/tmp/mapdata');
const load = name => import(pathToFileURL(createRequire(path.join(DEPS, 'package.json')).resolve(name)).href);
const topojson = await load('topojson-client');
const d3 = await load('d3-geo');
const readJSON = p => JSON.parse(fs.readFileSync(p, 'utf8'));

const Q = 100;      // hundredths of a degree: about 2 px at the deepest zoom
const EDGE = 0.5;   // degrees of latitude between points on a cut along the seam
const page = fs.readFileSync(path.join(ROOT, 'atlas-map.html'), 'utf8');
const LAM0 = Number((page.match(/LAM0 = (-?[\d.]+)/) || [])[1]);
if (!isFinite(LAM0)) throw new Error('LAM0 not found in atlas-map.html');

// Turn the sphere so the map's seam is the antimeridian, then let d3 cut there: a line that
// crosses the seam breaks into two, a shape that crosses it becomes one shape on each side.
const cut = d3.geoProjection((x, y) => [x, y]).rotate([-LAM0, 0]).scale(180 / Math.PI).translate([0, 0]).precision(0);

function pieces(object) {
  const out = [];
  let run = null;
  d3.geoStream(object, cut.stream({
    polygonStart() {}, polygonEnd() {}, sphere() {},
    lineStart() { run = []; },
    point(x, y) { run.push([x, -y]); },
    lineEnd() { if (run && run.length) out.push(run); run = null; },
  }));
  return out;
}

// d3 reads a shape whose rings wind the other way as all the world but the shape.
function upright(feature) {
  if (d3.geoArea(feature) <= 2 * Math.PI) return feature;
  const g = feature.geometry, flip = p => p.map(r => r.slice().reverse());
  return { type: 'Feature', properties: {}, geometry: {
    type: g.type, coordinates: g.type === 'Polygon' ? flip(g.coordinates) : g.coordinates.map(flip) } };
}

// Points on a cut along the seam follow its curve: one every EDGE degrees.
function alongSeam(run) {
  const out = [];
  run.forEach((p, i) => {
    const q = i ? run[i - 1] : null;
    if (q && Math.abs(p[0]) > 179.999 && Math.abs(q[0]) > 179.999 && p[0] * q[0] > 0) {
      const n = Math.floor(Math.abs(p[1] - q[1]) / EDGE);
      for (let k = 1; k < n; k++) out.push([p[0], q[1] + (p[1] - q[1]) * k / n]);
    }
    out.push(p);
  });
  return out;
}

function encode(run, closed) {
  let pts = alongSeam(run).map(([x, y]) => [Math.round(Math.max(-180, Math.min(180, x)) * Q), Math.round(y * Q)]);
  pts = pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  if (closed && pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < (closed ? 3 : 2)) return null;
  const flat = [pts[0][0], pts[0][1]];
  for (let i = 1; i < pts.length; i++) flat.push(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return flat;
}

function rings(features) {
  return features.flatMap(f => pieces(upright(f))).map(r => encode(r, true)).filter(Boolean);
}

const atlas = n => readJSON(path.join(DEPS, 'node_modules', 'world-atlas', n));
const landTopo = atlas('land-50m.json'), world = atlas('countries-50m.json');
const landFeatures = topojson.feature(landTopo, landTopo.objects.land).features;
const lakeFeatures = readJSON(path.join(DEPS, 'ne_50m_lakes.geojson')).features.filter(f => f.geometry);
const mesh = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);

const land = rings(landFeatures), lakes = rings(lakeFeatures);
const lines = pieces(mesh).map(r => encode(r, false)).filter(Boolean);
const head = { source: 'Natural Earth 4.1.0 (public domain) via world-atlas 2.0.2 and natural-earth-vector v4.1.0; built by scripts/build_map_lines.mjs', lon0: LAM0, q: Q };
const write = (name, body) => {
  const file = path.join(ROOT, 'basemap', name), text = JSON.stringify(Object.assign({}, head, body)) + '\n';
  fs.writeFileSync(file, text);
  const n = Object.values(body).reduce((s, list) => s + list.reduce((t, r) => t + r.length / 2, 0), 0);
  console.log('wrote basemap/%s: %d KB, %d points in %s', name, Math.round(text.length / 1024), n,
    Object.entries(body).map(([k, v]) => v.length + ' ' + k).join(', '));
};
write('land.json', { land, lakes });
write('borders.json', { lines });
