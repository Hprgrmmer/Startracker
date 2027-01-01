// Loads the catalogues and gives every object in the sky the same shape:
// { kind, id, name, vec(ms) -> J2000 unit vector, fov, mag }.
import { fromRaDec, toRaDec, dot, norm } from './math.js';
import { PLANETS, bodyVector, illumination, constellationOf } from './ephemeris.js';

export const PLANET_COLOR = { Mercury: '#e9d9c4', Venus: '#fff8e4', Mars: '#ff9d6c', Jupiter: '#fff0d2', Saturn: '#f6dfa6' };
const TYPES = { snr: 'Supernova remnant', gc: 'Globular cluster', oc: 'Open cluster', sfr: 'Nebula', pn: 'Planetary nebula',
  s: 'Spiral galaxy', e: 'Elliptical galaxy', sd: 'Dwarf galaxy', i: 'Irregular galaxy', g: 'Galaxy', pos: 'Star cloud', s0: 'Lenticular galaxy', rn: 'Reflection nebula' };
const DSO_NAMES = { M7: 'Ptolemy’s Cluster', M31: 'Andromeda Galaxy', M33: 'Triangulum Galaxy', M44: 'Beehive Cluster', M51: 'Whirlpool Galaxy',
  M13: 'Great Hercules Cluster', M24: 'Sagittarius Star Cloud' };
// Southern and non-Messier showpieces, J2000 degrees, size in arcminutes.
const EXTRA_DSO = [
  { id: 'NGC 869', name: 'Double Cluster', type: 'oc', mag: 3.7, size: 60, ra: 35.1, dec: 57.14 },
  { id: 'Mel 25', name: 'Hyades', type: 'oc', mag: .5, size: 330, ra: 66.75, dec: 15.87 },
  { id: 'NGC 5139', name: 'Omega Centauri', type: 'gc', mag: 3.9, size: 55, ra: 201.69, dec: -47.48 },
  { id: 'NGC 104', name: '47 Tucanae', type: 'gc', mag: 4, size: 44, ra: 6.02, dec: -72.08 },
  { id: 'NGC 3372', name: 'Carina Nebula', type: 'sfr', mag: 1, size: 120, ra: 161.27, dec: -59.87 },
  { id: 'LMC', name: 'Large Magellanic Cloud', type: 'i', mag: .9, size: 540, ra: 80.89, dec: -69.76 },
  { id: 'SMC', name: 'Small Magellanic Cloud', type: 'i', mag: 2.7, size: 260, ra: 13.19, dec: -72.83 },
  { id: 'NGC 4755', name: 'Jewel Box', type: 'oc', mag: 4.2, size: 10, ra: 193.42, dec: -60.36 },
  // Favourites of the Hubble and Webb telescopes.
  { id: 'IC 434', name: 'Horsehead Nebula', type: 'sfr', mag: 6.8, size: 8, ra: 85.245, dec: -2.458 },
  { id: 'NGC 7293', name: 'Helix Nebula', type: 'pn', mag: 7.6, size: 16, ra: 337.41, dec: -20.837 },
  { id: 'NGC 6543', name: 'Cat’s Eye Nebula', type: 'pn', mag: 8.1, size: 5, ra: 269.639, dec: 66.633 },
  { id: 'NGC 3132', name: 'Southern Ring Nebula', type: 'pn', mag: 9.9, size: 1.5, ra: 151.757, dec: -40.436 },
  { id: 'NGC 3324', name: 'Cosmic Cliffs', type: 'sfr', mag: 6.7, size: 11, ra: 159.2, dec: -58.62 },
  { id: 'NGC 2070', name: 'Tarantula Nebula', type: 'sfr', mag: 8, size: 30, ra: 84.68, dec: -69.1 },
  { id: 'NGC 346', name: '', type: 'sfr', mag: 10.3, size: 8, ra: 14.77, dec: -72.17 },
  { id: 'NGC 4038', name: 'Antennae Galaxies', type: 'i', mag: 10.3, size: 5, ra: 180.47, dec: -18.88 },
  { id: 'NGC 1300', name: '', type: 's', mag: 10.4, size: 6, ra: 49.92, dec: -19.41 },
  { id: 'HCG 92', name: 'Stephan’s Quintet', type: 'g', mag: 13.6, size: 4, ra: 339, dec: 33.96 },
  { id: 'Cartwheel', name: 'Cartwheel Galaxy', type: 'g', mag: 15.2, size: 1.2, ra: 9.42, dec: -33.716 },
  { id: 'IC 2602', name: 'Southern Pleiades', type: 'oc', mag: 1.9, size: 100, ra: 160.73, dec: -64.4 },
];

export const fixed = (ra, dec) => { const v = fromRaDec(ra, dec); return () => v; };

export async function loadCatalog(base = new URL('../data/', import.meta.url), get = url => fetch(url)) {
  const load = async (name, as) => {
    const res = await get(new URL(name, base));
    if (!res.ok) throw new Error(`${name} did not load (${res.status})`);
    return res[as]();
  };
  const [csv, cons, messier, places, faint] = await Promise.all([
    load('stars.csv', 'text'), load('constellations.json', 'json'), load('deepsky.json', 'json'), load('places.json', 'json'), load('faint.csv', 'text')]);
  return buildCatalog(csv, cons, messier, places, faint);
}

export function buildCatalog(csv, cons, messier, places, faint = '') {
  const conById = new Map();
  for (const c of cons) {
    const v = norm(c.lines.length ? c.lines.flat().map(p => fromRaDec(...p)).reduce((s, p) => s.map((x, i) => x + p[i]), [0, 0, 0]) : fromRaDec(c.ra, c.dec));
    const reach = Math.max(8, ...c.lines.flat().map(p => Math.acos(Math.min(1, dot(v, fromRaDec(...p)))) * 180 / Math.PI));
    conById.set(c.id, { kind: 'constellation', id: c.id, name: c.name, english: c.en, rank: c.rank, vec: () => v,
      lines: c.lines.map(l => l.map(p => fromRaDec(...p))), fov: Math.min(75, reach * 2.9) });
  }
  const stars = csv.trim().split('\n').slice(1).map(line => {
    const [hip, ra, dec, mag, bv, con, desig, name] = line.split(',');
    const v = fromRaDec(+ra, +dec);
    return { kind: 'star', id: 'HIP ' + hip, name, mag: +mag, bv: +bv, con, desig, v, vec: () => v, fov: 50 };
  });
  for (const s of stars) if (!s.name && s.desig && s.con) s.code = `${s.desig} ${s.con}`;
  const deep = [...messier.map(d => ({ ...d, name: DSO_NAMES[d.id] ?? d.name })), ...EXTRA_DSO].map(d => ({
    kind: 'deep', id: d.id, name: d.name || d.id, type: d.type, ra: d.ra, dec: d.dec, typeText: TYPES[d.type] ?? 'Deep-sky object', mag: d.mag, size: d.size,
    vec: fixed(d.ra, d.dec), fov: Math.min(40, Math.max(12, d.size / 60 * 5)) }));
  return { stars, constellations: [...conById.values()], conById, deep,
    faint: faint.trim().split('\n').slice(1).map(l => { const [ra, dec, mag, bv] = l.split(','); return { v: fromRaDec(+ra, +dec), mag: +mag, bv: +bv }; }),
    places: places.map(([name, region, lat, lon, tz]) => ({ name, region, lat, lon, tz })) };
}

/** Solar-system targets, which depend on where you stand. Positions are cached for the current instant. */
export function solarSystem(obs) {
  return ['Sun', 'Moon', ...PLANETS].map(name => {
    let at, v;
    return { kind: name === 'Sun' ? 'sun' : name === 'Moon' ? 'moon' : 'planet', id: name, name, color: PLANET_COLOR[name], fov: 50,
      vec: ms => (at === ms ? v : (at = ms, v = bodyVector(name, ms, obs))), light: ms => illumination(name, ms) };
  });
}

/** Short designation such as "α CMa", or the Hipparcos number. */
export const starCode = s => s.desig && s.con ? `${s.desig} ${s.con}` : s.id;
export const conAt = (cat, v) => cat.conById.get(constellationOf(...toRaDec(v)).symbol);
