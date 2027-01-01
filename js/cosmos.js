// What's in the 3D universe: worlds, their facts, and the distances of famous objects. Positions are in astronomical units, J2000 equatorial, from the Sun.
import * as A from '../vendor/astronomy.js';
import { apply, cross, norm, transpose, fromRaDec } from './math.js';
import { GALACTIC } from './sky.js';

export const KM = 1 / 149597870.7, LY = 63241.077, MLY = LY * 1e6;
const HELP = 'https://alasky.cds.unistra.fr/Planets/CDS_P_';
/** [name, radius km, map, colour, year in days, text]. `far` is a sharper tiled map: [address, file type, deepest level]. */
const W = (name, km, map, color, year, text, more = {}) => ({ id: name, name, kind: 'body', r: km * KM, map, color, year, text, ...more });
export const WORLDS = [
  W('Sun', 695700, null, '#fff1c9', 0, 'Our star. It holds 99.8% of everything in the Solar System, and its light takes 8 minutes to reach us.'),
  W('Mercury', 2439.7, 'photos/globe-mercury.jpg', '#b9b0a6', 87.97, 'The smallest planet, barely bigger than our Moon. Days reach 430 °C and nights fall to −180 °C.', { far: [HELP + 'Mercury_MESSENGER-MDIS-LOI-166m', 'jpg', 5] }),
  W('Venus', 6051.8, 'photos/globe-venus.jpg', '#e8d3a2', 224.7, 'Hotter than Mercury, under clouds of sulphuric acid. This is the ground below them, mapped by radar.', { air: [.9, .75, .45] }),
  W('Earth', 6371, 'worlds/earth.webp', '#7fb2f0', 365.26, 'You are here. Scroll out to leave.', { far: [HELP + 'Earth_BlueMarble', 'jpg', 5], air: [.35, .6, 1] }),
  W('Moon', 1737.4, 'worlds/moon.webp', '#d8d6d2', 27.32, 'The only other world people have walked on. Its relief here is real, measured by laser from orbit.', { parent: 'Earth', far: [HELP + 'Moon_LROC-WAC-100m', 'jpg', 6], relief: 'moon', names: 'moon' }),
  W('Mars', 3389.5, 'worlds/mars.webp', '#e58b5d', 686.98, 'A cold desert with the tallest volcano and one of the deepest canyons known. Its relief here is real, measured by laser from orbit.', { far: [HELP + 'Mars_Tianwen1-MoRIC', 'png', 7], relief: 'mars', names: 'mars', air: [.75, .5, .35] }),
  W('Jupiter', 71492, 'photos/globe-jupiter.jpg', '#e6cba6', 4332.6, 'The giant: 1,300 Earths would fit inside. There is no ground, only cloud getting deeper.', { squash: .935 }),
  W('Io', 1821.6, 'worlds/io.webp', '#e8d876', 0, 'The most volcanic world known, squeezed and heated by Jupiter’s gravity.', { parent: 'Jupiter' }),
  W('Europa', 1560.8, 'worlds/europa.webp', '#dfd2bd', 0, 'A shell of cracked ice over what is probably a deep salty ocean.', { parent: 'Jupiter' }),
  W('Ganymede', 2631.2, 'worlds/ganymede.webp', '#b9aa97', 0, 'The largest moon in the Solar System, bigger than Mercury.', { parent: 'Jupiter' }),
  W('Callisto', 2410.3, 'worlds/callisto.webp', '#8f8375', 0, 'One of the most heavily cratered surfaces there is, hardly changed in four billion years.', { parent: 'Jupiter' }),
  W('Saturn', 60268, 'photos/globe-saturn.jpg', '#ead9ab', 10759, 'Its rings are 280,000 km wide and, in most places, only about 10 metres thick.', { squash: .902, rings: true }),
  W('Uranus', 25559, null, '#a9dbe0', 30689, 'An ice giant tipped on its side, so each pole gets 42 years of sunlight, then 42 of night.', { squash: .977 }),
  W('Neptune', 24764, null, '#7fa9dc', 60190, 'The farthest planet. Its winds are the fastest known, up to 2,000 km/h.', { squash: .983 }),
  W('Pluto', 1188.3, 'worlds/pluto.webp', '#d9c3ab', 90560, 'Seen up close only once, in 2015. The bright plain is frozen nitrogen. The grey south has never been photographed.'),
];

const xyz = v => [v.x, v.y, v.z], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** Where every world is, and how it's turned: { id: { at, N, X, Y } }, its pole, prime meridian and 90 degrees east. */
export function ephemeris(ms) {
  const t = A.MakeTime(new Date(ms)), out = {}, moons = A.JupiterMoons(t);
  for (const w of WORLDS) {
    const moon = w.parent === 'Jupiter' ? moons[w.id.toLowerCase()] : null;
    const at = w.id === 'Sun' ? [0, 0, 0] : moon ? add(out.Jupiter.at, xyz(moon)) : w.id === 'Moon' ? add(out.Earth.at, xyz(A.GeoMoon(t))) : xyz(A.HelioVector(w.id, t));
    let N, X;
    if (moon) { X = norm(xyz(moon).map(v => -v)); N = norm(cross(xyz(moon), [moon.vx, moon.vy, moon.vz])); } // these keep one face to Jupiter
    else { const a = A.RotationAxis(w.id, t), s = a.spin * Math.PI / 180; N = xyz(a.north); const Q = norm([-N[1], N[0], 0]), R = cross(N, Q); X = Q.map((q, i) => q * Math.cos(s) + R[i] * Math.sin(s)); }
    out[w.id] = { at, N, X, Y: cross(N, X) };
  }
  return out;
}
/** A planet's path, once around the Sun, or the Moon's around the Earth. */
export function orbit(w, ms, n = 240) {
  const out = []; for (let i = 0; i <= n; i++) { const t = A.MakeTime(new Date(ms + (i / n - .5) * w.year * 864e5)); out.push(...xyz(w.id === 'Moon' ? A.GeoMoon(t) : A.HelioVector(w.id, t))); } return out;
}

export const ECLIPTIC = [0, -.3977772, .9174821], GALAXY_POLE = GALACTIC[2];
const fromGalactic = v => apply(transpose(GALACTIC), v);
/** Distance in light-years to objects we have photographs of. Galaxies are in millions. */
const NEAR = { M42: 1344, M45: 444, M16: 5700, M17: 5500, M8: 4100, M20: 4100, M1: 6500, M57: 2570, M27: 1360, M13: 22200, M22: 10400, 'NGC 104': 14500, 'NGC 5139': 17090, M11: 6200, M44: 610, 'NGC 869': 7500, 'NGC 3372': 8500, 'NGC 3324': 8500, 'NGC 4755': 6400, 'IC 434': 1375, 'NGC 7293': 655, 'NGC 6543': 3300, 'NGC 3132': 2000 };
const FAR = { LMC: .163, SMC: .204, 'NGC 2070': .163, 'NGC 346': .204, M31: 2.5, M33: 2.73, M81: 11.8, M82: 11.8, M83: 15, M64: 17, M101: 21, M51: 28, M104: 31, M74: 32, 'NGC 1300': 61, 'NGC 4038': 65, 'HCG 92': 290, Cartwheel: 500 };
const TEXT = { M31: 'The nearest big galaxy, and the farthest thing most people can see by eye. It’s drifting towards us.', LMC: 'A small galaxy that keeps the Milky Way company.', SMC: 'A small galaxy that keeps the Milky Way company.', M42: 'The nearest big cloud where stars are being born.', M1: 'What’s left of a star that people saw explode in the year 1054.', M16: 'Home of the Pillars of Creation, towers of gas a few light-years tall.', M13: 'A ball of several hundred thousand old stars.', M104: 'A huge bright bulge circled by a dark lane of dust.', Cartwheel: 'A smaller galaxy fell straight through this one and sent out a ripple of new stars.', 'HCG 92': 'Four of these five galaxies are pulling each other apart. The fifth only happens to be in front.' };
export function famous(cat, photos) {
  return photos.filter(p => NEAR[p.id] || FAR[p.id]).reduce((all, p) => {
    const ly = NEAR[p.id] ?? FAR[p.id] * 1e6, o = cat.deep.find(d => d.id === p.id), had = all.find(x => x.id === p.id);
    const size = 2 * Math.tan(p.fov * Math.PI / 360) * ly * LY, pic = { photo: p, size };
    if (had) { had.pics.push(pic); had.pics.sort((a, b) => b.size - a.size); had.r = had.pics.at(-1).size / 2; }
    else all.push({ id: p.id, name: o?.name || p.id, kind: FAR[p.id] ? 'galaxy' : 'nebula', outside: !!FAR[p.id], ly, pos: p.frame[2].map(c => c * ly * LY), pics: [pic], r: size / 2, text: TEXT[p.id] ?? '' });
    return all;
  }, []);
}
/** Landing sites: name, latitude, longitude, what it was. */
export const LANDINGS = { Moon: [['Apollo 11', .674, 23.473, 'First people on the Moon, 1969'], ['Apollo 12', -3.012, -23.422, '1969'], ['Apollo 14', -3.645, -17.471, '1971'], ['Apollo 15', 26.132, 3.634, 'First lunar rover, 1971'], ['Apollo 16', -8.973, 15.5, '1972'], ['Apollo 17', 20.191, 30.772, 'The last people there so far, 1972'], ['Luna 9', 7.08, -64.37, 'First soft landing, 1966'], ['Chang’e 4', -45.444, 177.599, 'First landing on the far side, 2019'], ['Chandrayaan-3', -69.373, 32.319, 'Farthest south so far, 2023']],
  Mars: [['Viking 1', 22.27, -47.95, 'First long-lived lander, 1976'], ['Viking 2', 47.64, 134.29, '1976'], ['Pathfinder', 19.1, -33.25, 'First rover, 1997'], ['Spirit', -14.568, 175.473, 'Rover, 2004 to 2010'], ['Opportunity', -1.946, -5.527, 'Rover, drove 45 km, 2004 to 2018'], ['Phoenix', 68.22, -125.75, 'Touched ice, 2008'], ['Curiosity', -4.59, 137.44, 'Rover, since 2012'], ['InSight', 4.5, 135.62, 'Listened for marsquakes, 2018'], ['Perseverance', 18.44, 77.45, 'Rover, since 2021'], ['Zhurong', 25.07, 109.93, 'Rover, 2021']] };

/** Landmarks far beyond our neighbours: [name, right ascension, declination, million light-years away today, kind, text]. */
export const DEEP = [
  ['Virgo Cluster', 187.7, 12.4, 54, 'cluster', 'The nearest big city of galaxies, with more than a thousand of them. Its pull slows our own galaxy’s drift.'], ['Fornax Cluster', 54.6, -35.5, 62, 'cluster', 'A small, dense cluster in the southern sky.'],
  ['Centaurus Cluster', 192.2, -41.3, 170, 'cluster', 'A cluster near the region everything around us is being pulled towards.'], ['Hydra Cluster', 159.2, -27.5, 190, 'cluster', 'A cluster of over a hundred bright galaxies.'],
  ['Norma Cluster', 243.6, -60.9, 220, 'cluster', 'A massive cluster near the Great Attractor, half hidden behind the Milky Way.'], ['Perseus Cluster', 49.95, 41.5, 240, 'cluster', 'Thousands of galaxies in a cloud of gas hotter than the middle of the Sun.'],
  ['Coma Cluster', 194.95, 27.98, 320, 'cluster', 'Galaxies here move so fast that in 1933 Fritz Zwicky concluded something unseen must hold them together.'], ['Hercules Cluster', 241.3, 17.75, 500, 'cluster', 'A young cluster, full of spiral galaxies that are colliding.'],
  ['Shapley Supercluster', 202, -31.5, 650, 'cluster', 'The greatest gathering of galaxies anywhere near us.'],
  ['3C 273', 187.278, 2.052, 2440, 'quasar', 'The brightest quasar in our sky: gas falling into a giant black hole, outshining its whole galaxy.'], ['TON 618', 187.104, 31.477, 18200, 'quasar', 'Home of one of the heaviest black holes known, tens of billions of Suns.'],
  ['GN-z11', 189.106, 62.242, 32000, 'early galaxy', 'Its light set out about 13.3 billion years ago. Space has stretched since then, so it’s now much farther away.'], ['JADES-GS-z14-0', 53.083, -27.856, 33800, 'early galaxy', 'Webb found this galaxy already shining about 300 million years after the Big Bang.'],
].map(([name, ra, dec, mly, kind, text]) => ({ id: name, name, kind, ly: mly * 1e6, pos: fromRaDec(ra, dec).map(c => c * mly * MLY), r: 0, text, deep: true }));

const CENTRE = 26670; // light-years from the Sun to the middle of the galaxy
export const CORE = fromRaDec(266.417, -29.008).map(v => v * CENTRE * LY);
/** The Milky Way as soft dots: [x, y, z, r, g, b, size, glow], light-years. Arms follow radio measurements of young stars (Reid and others, 2019); between them it's a model. */
export function milkyWay(n = 110000) {
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2832 * rnd());
  const KPC = 3261.56, R0 = CENTRE / KPC, ARMS = [[18, 4.46, -1, 19.5, .7], [23, 4.91, 14.1, 12.1, 1.2], [24, 6.04, 15, 10, .8], [9, 8.26, 11.4, 11.4, .3], [40, 8.87, 10.3, 8.7, 1.2], [18, 12.24, 5, 9.4, .6]]; // kink angle, radius there, pitch either side, weight
  const out = new Float32Array(n * 8), total = ARMS.reduce((s, a) => s + a[4], 0);
  for (let i = 0; i < n; i++) {
    const kind = rnd(); let x, y, z, c, size, glow;
    if (kind < .16) { const r = Math.abs(gauss()), a = rnd() * 6.2832, u = Math.sqrt(r) * .9 * Math.cos(a) * 2.1, v = Math.sqrt(r) * .9 * Math.sin(a), q = 28 / 57.3; x = u * Math.cos(q) - v * Math.sin(q); y = u * Math.sin(q) + v * Math.cos(q); z = gauss() * .45 * Math.exp(-Math.hypot(u, v) / 3); x = R0 - x; c = [1, .8 + rnd() * .1, .56]; size = 420; glow = .13; } // bar and bulge
    else {
      let R, b; const arm = kind < .74;
      if (arm) { let w = rnd() * total, k = 0; while ((w -= ARMS[k][4]) > 0) k++; const [bk, rk, p1, p2] = ARMS[k], span = k === 3 ? 70 : 250; b = bk + (rnd() * 2 - 1) * span; R = rk * Math.exp(-(b - bk) / 57.3 * Math.tan((b < bk ? p1 : p2) / 57.3)) + gauss() * .42; if (R < 3.2 || R > 15.5 || rnd() > Math.exp(-(R - 4) / 9)) { i--; continue; } b /= 57.3; }
      else { R = -2.9 * Math.log(rnd() * rnd() + 1e-9); b = rnd() * 6.2832; if (R > 16) { i--; continue; } }
      x = R0 - R * Math.cos(b); y = R * Math.sin(b); z = gauss() * (arm ? .07 : .16);
      const pink = arm && rnd() < .05; c = pink ? [1, .42, .55] : arm ? [.62 + rnd() * .2, .76, 1] : [1, .88, .72]; size = pink ? 380 : arm ? 360 : 460; glow = pink ? .9 : arm ? .7 : .55; if (rnd() < .07) { size = arm ? 2600 : 3600; glow = arm ? .1 : .08; } // a few wide, faint ones for the haze
    }
    out.set([...fromGalactic([x * KPC, y * KPC, z * KPC]), ...c, size * (.5 + rnd()), glow], i * 8);
  }
  return out;
}
