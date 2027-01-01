// Draws the Moon and planets as a small telescope shows them, oriented as they stand in the sky.
import { RAD, cross, dot, norm, clamp } from './math.js';
import { planetDisc, pole, libration, sunFrom, jupiterMoons, illumination } from './ephemeris.js';

// Lunar seas: latitude, longitude (east positive), half-height, half-width, darkness.
const SEAS = [[33, -16, 17, 19, 1], [28, 17.5, 10, 11, 1], [8.5, 31, 11, 14, 1], [17, 59, 6.5, 8.5, 1], [-7.8, 51, 13, 10, .8], [-15, 35, 6, 6, .8],
  [-21, -16.6, 10, 12, .8], [-24, -38.6, 7, 7, .95], [22, -56, 22, 15, .9], [0, -46, 14, 17, .85], [-10, -23, 7, 8, .85], [7, -31, 8, 9, .7],
  [13, 3.6, 5, 5, .7], [56, -5, 3.5, 30, .6], [2, 2, 3, 4, .5], [51.6, -9.4, 1.7, 2.4, .9], [-5.5, -68, 2, 3, .9]];
// Bright craters: latitude, longitude, size, brightness, ray length.
const CRATERS = [[-43.3, -11.4, 2.2, .5, 60], [9.6, -20, 2.4, .32, 16], [8.1, -38, 1.5, .32, 11], [23.7, -47.5, 1.6, .5, 6], [-8.9, 61, 3, .2, 6], [16.1, 46.8, 1.4, .4, 8]];

const cell = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (cell(i, j) * (1 - a) + cell(i + 1, j) * a) * (1 - b) + (cell(i, j + 1) * (1 - a) + cell(i + 1, j + 1) * a) * b;
}
const fbm = (x, y) => noise(x, y) * .55 + noise(x * 2.1, y * 2.1) * .3 + noise(x * 4.3, y * 4.3) * .15;

/** Swaps the drawn Moon for a real photographic map, brightness only. Resolves true once it's in use. */
export async function loadMoonMap(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`Moon map: ${r.status}`);
  const img = await createImageBitmap(await r.blob()), c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d');
  g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, a = new Float32Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = Math.min(1.15, d[i * 4] / 255 * 1.3 + .04);
  albedo = a; wide = c.width; return true;
}

let wide = 720, albedo; // brightness map, `wide` by half as many; drawn here unless the real one loads
function moonMap() {
  if (albedo) return albedo;
  albedo = new Float32Array(720 * 360);
  for (let j = 0; j < 360; j++) for (let i = 0; i < 720; i++) {
    const lat = 90 - j / 2, lon = i / 2 - 180;
    let sea = 0;
    if (Math.abs(lon) < 95) for (const [a, o, h, w, k] of SEAS) {
      const dx = (lon - o) * Math.cos(lat * RAD) / (w * Math.cos(a * RAD)), dy = (lat - a) / h;
      const d = Math.hypot(dx, dy) + (fbm(lon * .16 + o, lat * .16) - .5) * .75;
      sea = Math.max(sea, clamp((1.12 - d) / .3, 0, 1) * k);
    }
    let v = .80 + (fbm(lon * .5, lat * .5) - .5) * .26 - sea * (.37 + .12 * fbm(lon * .2, lat * .2));
    for (const [a, o, r, b, rays] of CRATERS) {
      const dx = (lon - o) * Math.cos(lat * RAD), dy = lat - a, d = Math.hypot(dx, dy);
      if (d > rays) continue;
      const spoke = Math.max(0, noise(Math.atan2(dy, dx) * 5 + o, 3) - .45) * 1.7;
      v += b * Math.exp(-((d / r) ** 2)) + b * .55 * spoke * (1 - d / rays) ** 1.3;
    }
    albedo[j * 720 + i] = v;
  }
  return albedo;
}

/** Right and up unit vectors (J2000) on the sky plane, with `zenith` up. */
function plane(f, zenith) { const r = norm(cross(f, zenith)); return [r, cross(r, f)]; }

/** Renders the Moon's disc into a canvas `size` pixels square. */
export function paintMoon(canvas, size, target, ms, zenith) {
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), img = g.createImageData(size, size), map = moonMap(), W = wide, px = W / 360;
  const f = target.vec(ms), [r, u] = plane(f, zenith), e = f.map(x => -x);
  const sun = sunFrom('Moon', ms), s = [dot(sun, r), dot(sun, u), dot(sun, e)];
  const N = pole('Moon', ms), x0 = norm(e.map((c, i) => c - dot(e, N) * N[i])), y0 = cross(N, x0), turn = libration(ms).elon;
  const lit = illumination('Moon', ms).phase_fraction, shine = .10 * (1 - lit) ** 1.5 + .004;
  const R = size / 2 - 1;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + .5 - size / 2) / R, y = (size / 2 - j - .5) / R, q = x * x + y * y;
    if (q > 1.03) continue;
    const z = Math.sqrt(Math.max(0, 1 - q)), n = [0, 1, 2].map(k => x * r[k] + y * u[k] + z * e[k]);
    const lat = Math.asin(clamp(dot(n, N), -1, 1)) / RAD, lon = Math.atan2(dot(n, y0), dot(n, x0)) / RAD + turn;
    const at = (a, o) => map[clamp(Math.floor((90 - a) * px), 0, W / 2 - 1) * W + ((Math.floor((o + 180) * px) % W) + W) % W];
    const a = at(lat, lon), sunUp = x * s[0] + y * s[1] + z * s[2];
    const rough = (fbm(lon * 1.1 + 50, lat * 1.1) - .5) * .5 * (1 - clamp(sunUp * 2.2, 0, 1)); // relief shows near the terminator
    const light = clamp((sunUp + rough * .35) * 3.2, 0, 1) ** .8 * (.62 + .38 * clamp(sunUp, 0, 1));
    const edge = clamp((1.0 - Math.sqrt(q)) * R + .5, 0, 1), p = (j * size + i) * 4;
    img.data[p] = 255 * clamp(a * (light * 1.16 + shine * .8), 0, 1);
    img.data[p + 1] = 255 * clamp(a * (light * 1.13 + shine), 0, 1);
    img.data[p + 2] = 255 * clamp(a * (light * 1.05 + shine * 1.45), 0, 1);
    img.data[p + 3] = 255 * edge;
  }
  g.putImageData(img, 0, 0);
}

const SQUASH = { Jupiter: .935, Saturn: .902 }, maps = {};
/** Half the width of a planet's picture, in planet radii: room for Saturn's rings. */
export const reach = id => id === 'Saturn' ? 2.36 : 1.03;
const pixels = async url => {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const img = await createImageBitmap(await r.blob()), c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d');
  g.drawImage(img, 0, 0); return { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data };
};
/** Loads the surface maps, telling `done` as each arrives. */
export function loadGlobes(base, done) {
  for (const id of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']) pixels(new URL(`globe-${id.toLowerCase()}.jpg`, base)).then(async m => {
    if (id === 'Saturn') m.ring = await pixels(new URL('saturn-ring.png', base));
    maps[id] = m; done(id);
  }).catch(e => console.warn('Planet map not loaded.', e.message));
}
export const hasGlobe = id => !!maps[id];

/** A planet as it faces us now: surface map turned to the right hour, lit from the Sun's side, rings in front and behind. */
export function paintGlobe(canvas, size, target, ms, zenith) {
  const map = maps[target.id], { N, X, Y } = planetDisc(target.id, ms), f = target.vec(ms), [r, u] = plane(f, zenith), e = f.map(x => -x), sun = sunFrom(target.id, ms);
  canvas.width = canvas.height = size; const g = canvas.getContext('2d'), img = g.createImageData(size, size), out = img.data;
  const R = size / 2 / reach(target.id), q = 1 / (SQUASH[target.id] ?? 1) - 1, puff = v => { const k = dot(v, N) * q; return [v[0] + k * N[0], v[1] + k * N[1], v[2] + k * N[2]]; };
  const E = puff(e), ee = dot(E, E), eN = dot(e, N), ring = map.ring;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + .5 - size / 2) / R, y = (size / 2 - j - .5) / R, at = (j * size + i) * 4, p = [x * r[0] + y * u[0], x * r[1] + y * u[1], x * r[2] + y * u[2]];
    const P = puff(p), b = dot(P, E), off = dot(P, P) - b * b / ee; // squared miss distance from the squashed globe
    let c = [0, 0, 0], a = 0, front = -9;
    if (off < 1) {
      const t = front = (-b + Math.sqrt(b * b - ee * (dot(P, P) - 1))) / ee, n = [P[0] + t * E[0], P[1] + t * E[1], P[2] + t * E[2]];
      const lat = Math.asin(clamp(dot(n, N), -1, 1)) / Math.PI, lon = Math.atan2(dot(n, Y), dot(n, X)) / (2 * Math.PI), mx = (lon + .5) * map.w - .5, my = clamp((.5 - lat) * map.h - .5, 0, map.h - 1.001);
      const ix = Math.floor(mx), iy = Math.floor(my), fx = mx - ix, fy = my - iy, tap = (h, v, k) => map.d[(v * map.w + (h + map.w) % map.w) * 4 + k];
      const light = clamp(dot(n, sun) * 1.5, 0, 1) ** .6;
      c = [0, 1, 2].map(k => ((tap(ix, iy, k) * (1 - fx) + tap(ix + 1, iy, k) * fx) * (1 - fy) + (tap(ix, iy + 1, k) * (1 - fx) + tap(ix + 1, iy + 1, k) * fx) * fy) * light);
      a = clamp((1 - Math.sqrt(off)) * R + .5, 0, 1);
    }
    if (ring && Math.abs(eN) > .004) {
      const t = -dot(p, N) / eN, d = Math.hypot(p[0] + t * e[0], p[1] + t * e[1], p[2] + t * e[2]), k = (d - 1.236) / 1.091; // C ring's inner edge to the A ring's outer
      if (k >= 0 && k < 1 && t > front) { const o = Math.floor(k * ring.w) * 4, ra = ring.d[o + 3] / 255, all = ra + a * (1 - ra); if (all > 0) c = c.map((v, n) => (ring.d[o + n] * ra + v * a * (1 - ra)) / all); a = all; }
    }
    out[at] = c[0]; out[at + 1] = c[1]; out[at + 2] = c[2]; out[at + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
}

export const hasEyepiece = t => ['Moon', 'Venus', 'Mercury', 'Mars', 'Jupiter', 'Saturn'].includes(t?.id);

/** Draws the telescope view; returns a caption. */
export function paintEyepiece(canvas, target, ms, zenith) {
  const size = canvas.clientWidth || 200, dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = canvas.height = size * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr); g.translate(size / 2, size / 2);
  const f = target.vec(ms), [r, u] = plane(f, zenith), flat = v => [dot(v, r), -dot(v, u)];
  const H = size / 2;
  if (target.id === 'Moon') {
    const disc = document.createElement('canvas'); paintMoon(disc, Math.round(size * .86 * dpr), target, ms, zenith);
    g.drawImage(disc, -H * .86, -H * .86, H * 1.72, H * 1.72);
    return wide > 720 ? 'The Moon as it stands in the sky at this hour. Map: Solar System Scope, from NASA data' : 'The Moon as it stands in the sky at this hour';
  }
  const globe = half => { const disc = document.createElement('canvas'); paintGlobe(disc, Math.round(half * 2 * dpr), target, ms, zenith); g.drawImage(disc, -half, -half, half * 2, half * 2); };
  if (target.id === 'Mars' && !hasGlobe('Mars')) return '';
  if (hasGlobe(target.id) && target.id !== 'Jupiter') {
    globe(H * (target.id === 'Saturn' ? .9 : .62)); const lit = Math.round(illumination(target.id, ms).phase_fraction * 100);
    return { Saturn: 'Saturn and its rings, tilted as they are tonight', Mars: 'The side of Mars facing us at this hour' }[target.id] ?? `${target.name}’s phase tonight, ${lit}% lit`;
  }
  if (target.id === 'Jupiter') {
    const moons = jupiterMoons(ms).map(m => ({ ...m, p: flat(m.v) })), widest = Math.max(9, ...moons.map(m => Math.hypot(...m.p)));
    const k = H * .84 / widest, R = k, [nx, ny] = flat(pole('Jupiter', ms)), tilt = Math.atan2(nx, -ny);
    if (hasGlobe('Jupiter')) globe(R * reach('Jupiter')); else { g.save(); g.rotate(tilt); g.beginPath(); g.ellipse(0, 0, R, R * .935, 0, 0, 7); g.clip();
    g.fillStyle = '#f3e3c4'; g.fillRect(-R, -R, 2 * R, 2 * R);
    g.fillStyle = '#b98d68'; g.fillRect(-R, -R * .38, 2 * R, R * .24); g.fillRect(-R, R * .12, 2 * R, R * .28);
    g.fillStyle = '#d9c3a0'; g.fillRect(-R, -R, 2 * R, R * .3); g.fillRect(-R, R * .68, 2 * R, R * .3); g.restore(); }
    g.font = '500 13px Ysabeau, sans-serif'; g.textAlign = 'center';
    const shown = moons.filter(m => Math.hypot(...m.p) > 1.05 || dot(m.v, f) < 0).sort((a, b) => a.p[0] - b.p[0]);
    const used = [[0, 5, R + 2]]; // keep names off the planet itself
    for (const m of shown) {
      const [x, y] = [m.p[0] * k, m.p[1] * k];
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 1.7, 0, 7); g.fill();
      const w = g.measureText(m.name).width / 2 + 2;
      const room = c => Math.sqrt(Math.max(0, (H - 4) ** 2 - (Math.abs(c) + 8) ** 2)) - w; // how far off centre a label fits at this height
      const spots = [18, -11, 32, -25, 46].map(d => y + d).filter(c => room(c) > 0).map(c => [clamp(x, -room(c), room(c)), c]);
      const free = spots.filter(([a, c]) => !used.some(q => Math.abs(q[0] - a) < w + q[2] && Math.abs(q[1] - c) < 13));
      const [lx, ly] = free.find(([a]) => Math.abs(a - x) < w) ?? free[0] ?? [x, y + 18];
      used.push([lx, ly, w]); g.fillStyle = '#b9c6e2'; g.fillText(m.name, lx, ly);
    }
    const hidden = moons.length - shown.length;
    return hidden ? `${hidden === 1 ? 'One moon is' : hidden + ' moons are'} hidden behind Jupiter right now` : 'Jupiter’s four big moons at this hour';
  }
  if (target.id === 'Saturn') {
    const R = H * .30, P = pole('Saturn', ms), [nx, ny] = flat(P), B = Math.asin(clamp(-dot(P, f), -1, 1));
    const open = Math.abs(Math.sin(B)), far = B > 0 ? -1 : 1; // which side of the ring passes behind the globe
    g.rotate(Math.atan2(nx, -ny));
    const half = side => { g.save(); g.beginPath(); g.rect(-H, side < 0 ? -H : 0, 2 * H, H); g.clip();
      for (const [a, b, c] of [[1.53, 1.95, '#e6d3a3'], [2.03, 2.27, '#c4b184'], [1.24, 1.52, '#6f6651']]) {
        g.fillStyle = c; g.beginPath(); g.ellipse(0, 0, R * b, Math.max(.6, R * b * open), 0, 0, 7); g.ellipse(0, 0, R * a, R * a * open, 0, 0, 7, true); g.fill('evenodd'); }
      g.restore(); };
    half(far);
    const s = g.createLinearGradient(0, -R, 0, R); for (const [o, c] of [[0, '#c7ab77'], [.35, '#ecd6a4'], [.5, '#f6e6bf'], [.65, '#ecd6a4'], [1, '#c2a470']]) s.addColorStop(o, c);
    g.fillStyle = s; g.beginPath(); g.ellipse(0, 0, R, R * .91, 0, 0, 7); g.fill();
    half(-far);
    return 'Saturn and its rings, tilted as they are tonight';
  }
  const sun = sunFrom(target.id, ms), [sx, sy] = flat(sun), lit = illumination(target.id, ms).phase_fraction, R = H * .5;
  g.rotate(Math.atan2(sy, sx)); // lit side to +x
  g.fillStyle = '#1b2440'; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  const s = g.createLinearGradient(-R * .4, 0, R, 0); s.addColorStop(0, target.id === 'Venus' ? '#b9ad94' : '#8d8173'); s.addColorStop(1, target.id === 'Venus' ? '#fffaf0' : '#d8c8b4');
  const q = 1 - 2 * lit; // terminator, from +1 (new) to -1 (full)
  g.fillStyle = s; g.beginPath(); g.arc(0, 0, R, -Math.PI / 2, Math.PI / 2); g.ellipse(0, 0, Math.abs(q) * R, R, 0, Math.PI / 2, -Math.PI / 2, q > 0); g.fill();
  return `${target.name}’s phase tonight, ${Math.round(lit * 100)}% lit`;
}
