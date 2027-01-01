// Turns the d3-celestial and city-timezones npm packages into the compact files in data/.
// Usage: node tools/build-data.mjs <d3-celestial dir> <city-timezones dir>
import fs from 'node:fs';
import path from 'node:path';

const [celestial, cities] = process.argv.slice(2);
if (!celestial || !cities) throw new Error('Pass the unpacked d3-celestial and city-timezones package folders.');
const out = path.join(import.meta.dirname, '..', 'data');
const read = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));
const r = (n, d) => +Number(n).toFixed(d);
const ra = lon => (lon + 360) % 360;
const rows = a => '[\n' + a.map(x => JSON.stringify(x)).join(',\n') + '\n]\n';

// Stars to magnitude 7: naked eye plus a little of what binoculars add.
const names = read(celestial, 'data/starnames.json');
const csv = ['hip,ra,dec,mag,bv,con,desig,name'];
for (const f of read(celestial, 'data/stars.8.json').features.sort((a, b) => a.properties.mag - b.properties.mag)) {
  const { mag, bv } = f.properties;
  if (mag > 7) continue;
  const [lon, dec] = f.geometry.coordinates;
  const n = names[f.id] ?? {};
  const label = mag < 5.5;
  const clean = s => (s ?? '').replace(/[,"\n]/g, ' ').trim();
  csv.push([f.id, r(ra(lon), 3), r(dec, 3), r(mag, 2), r(bv || 0.5, 2),
    label ? clean(n.c) : '', label ? clean(n.bayer || n.flam) : '', clean(n.name)].join(','));
}
fs.writeFileSync(path.join(out, 'stars.csv'), csv.join('\n') + '\n');
// Fainter ones down to 8, which only show when zoomed in.
const faint = read(celestial, 'data/stars.8.json').features.filter(f => f.properties.mag > 7).sort((a, b) => a.properties.mag - b.properties.mag)
  .map(({ geometry: { coordinates: [lon, dec] }, properties: { mag, bv } }) => [ra(lon).toFixed(3), dec.toFixed(3), mag.toFixed(1), Number(bv || .5).toFixed(1)].join(','));
fs.writeFileSync(path.join(out, 'faint.csv'), 'ra,dec,mag,bv\n' + faint.join('\n') + '\n');

const lines = new Map();
for (const f of read(celestial, 'data/constellations.lines.json').features) {
  const l = f.geometry.coordinates.map(s => s.map(([lon, dec]) => [r(ra(lon), 2), r(dec, 2)]));
  lines.set(f.id, [...(lines.get(f.id) ?? []), ...l]);
}
const cons = new Map();
for (const f of read(celestial, 'data/constellations.json').features) {
  if (cons.has(f.id)) continue; // Serpens comes in two halves
  const p = f.properties;
  cons.set(f.id, { id: f.id, name: (p.la || p.name).replace('Bootes', 'Boötes'), en: p.en, rank: +p.rank,
    ra: r(ra(f.geometry.coordinates[0]), 2), dec: r(f.geometry.coordinates[1], 2), lines: lines.get(f.id) ?? [] });
}
fs.writeFileSync(path.join(out, 'constellations.json'), rows([...cons.values()]));

const dso = [];
const size = d => Math.max(...String(d).split('x').map(Number).filter(Boolean), 1);
for (const f of read(celestial, 'data/messier.json').features) {
  const p = f.properties;
  dso.push({ id: f.id, name: (p.alt || '').replace('´', '’'), type: p.type, mag: p.mag, size: size(p.dim),
    ra: r(ra(f.geometry.coordinates[0]), 3), dec: r(f.geometry.coordinates[1], 3) });
}
fs.writeFileSync(path.join(out, 'deepsky.json'), rows(dso));

const all = read(cities, 'data/cityMap.json').filter(c => c.timezone && c.pop > 0).sort((a, b) => b.pop - a.pop);
const seen = new Set(), zones = new Set(), places = [];
for (const c of all) {
  const key = c.city_ascii + c.country + (c.iso2 === 'US' ? c.province : '');
  if (seen.has(key)) continue;
  if (c.pop < 150000 && zones.has(c.timezone)) continue;
  seen.add(key); zones.add(c.timezone);
  places.push([c.city, c.iso2 === 'US' ? c.province : c.country, r(c.lat, 2), r(c.lng, 2), c.timezone]);
}
fs.writeFileSync(path.join(out, 'places.json'), rows(places));
console.log({ stars: csv.length - 1, constellations: cons.size, deepsky: dso.length, places: places.length });
