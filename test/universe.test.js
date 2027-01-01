import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { facePoint, tileBox, tileShape, leaves, pictureAt, Tiles, hips } from '../js/tiles.js';
import { ephemeris, WORLDS, DEEP, KM, LY, MLY, CORE, milkyWay, orbit, LANDINGS } from '../js/cosmos.js';
import { distance, origin } from '../js/universe.js';
import { appFiles } from '../tools/make-app.mjs';

const len = v => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), read = f => new URL(`../${f}`, import.meta.url), json = f => JSON.parse(fs.readFileSync(read(f)));

test('tiles cover the sphere with equal areas and no gaps', () => {
  for (let f = 0; f < 12; f++) for (const [x, y] of [[0, 0], [.3, .7], [1, 1]]) assert.ok(Math.abs(len(facePoint(f, x, y)) - 1) < 1e-9);
  // Any direction lies within the circle around at least one tile at each level.
  for (let i = 0; i < 400; i++) { const z = 1 - 2 * (i + .5) / 400, a = i * 2.39996, r = Math.sqrt(1 - z * z), v = [r * Math.cos(a), r * Math.sin(a), z]; assert.ok(Array.from({ length: 48 }, (_, p) => tileShape(1, p)).some(t => Math.acos(Math.min(1, dot(t.mid, v))) <= t.r + 1e-6), `no tile at ${v}`); }
  assert.equal(leaves((t, o) => o === 2 || null, 5).length, 192);
});
test('a tile missing its picture borrows the right part of its parent', () => {
  const gl = {}, t = new Tiles(gl, { url: hips('https://x/y'), min: 0, max: 5 }); t.pump = () => {}; t.held.set(2 * 1e10 + 9, { tex: 'parent', turn: 0 });
  const part = t.find(3, 9 * 4 + 2, 1), box = tileBox(1, 2), [u, v] = pictureAt(part, 0, 0); assert.equal(part.tex, 'parent'); assert.equal(part.s, .5); assert.deepEqual([u, v], [box.y, box.x].map(k => k % 1));
  assert.equal(hips('r', 'png')(5, 12345), 'r/Norder5/Dir10000/Npix12345.png');
});
test('worlds sit at the right distances and the Moon keeps its face to us', () => {
  for (const ms of [Date.UTC(2027, 0, 1), Date.UTC(2031, 6, 9)]) {
    const e = ephemeris(ms), d = sub(e.Earth.at, e.Moon.at), km = len(d) / KM; assert.ok(km > 356000 && km < 407000, `${km}`); assert.ok(dot(d, e.Moon.X) / len(d) > Math.cos(11 * Math.PI / 180));
    const io = len(sub(e.Io.at, e.Jupiter.at)) / KM; assert.ok(Math.abs(io - 421800) < 4000, `${io}`); for (const w of WORLDS) { const { N, X, Y } = e[w.id]; assert.ok(Math.abs(dot(N, X)) < 1e-6 && Math.abs(len(Y) - 1) < 1e-6, w.id); }
  }
  const o = orbit(WORLDS.find(w => w.id === 'Mars'), Date.UTC(2027, 0, 1)); assert.ok(len(sub(o.slice(0, 3), o.slice(-3))) < .02); // closes on itself
});
test('the star, galaxy and name files make sense', () => {
  const { named } = json('data/universe/stars.json'), g = new Float32Array(new Uint8Array(fs.readFileSync(read('data/universe/galaxies.bin'))).buffer);
  const stars = new Float32Array(new Uint8Array(fs.readFileSync(read('data/universe/stars.bin'))).buffer), sirius = named.find(n => n[0] === 'Sirius'); assert.ok(Math.abs(len([...stars.slice(sirius[1] * 5, sirius[1] * 5 + 3)]) - 8.6) < .2);
  assert.ok(g.length / 4 > 10000 && g.every(Number.isFinite));
  const find = (w, n) => json(`worlds/${w}-names.json`).find(f => f[0] === n); let [, lat, lon, km] = find('moon', 'Tycho'); assert.ok(Math.abs(lat + 43.3) < .2 && Math.abs(lon + 11.2) < .3 && Math.abs(km - 85) < 3); [, lat, lon] = find('mars', 'Olympus Mons'); assert.ok(Math.abs(lat - 18.6) < .5 && Math.abs(lon + 133.8) < .8);
  for (const w in LANDINGS) for (const [n, a, b] of LANDINGS[w]) assert.ok(Math.abs(a) <= 90 && Math.abs(b) <= 180, n);
});
test('the Milky Way model surrounds its centre and holds the Sun in its disc', () => {
  const m = milkyWay(4000), mid = [0, 0, 0]; for (let i = 0; i < m.length; i += 8) for (let k = 0; k < 3; k++) mid[k] += m[i + k] / 4000; const c = CORE.map(v => v / LY); assert.ok(len(sub(mid, c)) < 7000, `${len(sub(mid, c))}`); assert.ok(m.every(Number.isFinite));
  for (const d of DEEP) assert.ok(len(d.pos) < 46500 * MLY, d.name);
});
test('distances read naturally', () => {
  assert.equal(distance(3475 * KM), '3,480 km'); assert.match(distance(5.2), /^5.2 times the Earth/); assert.equal(distance(4.2 * LY), '4.2 light-years'); assert.equal(distance(2.5 * MLY), '2.5 million light-years'); assert.equal(distance(93000 * MLY), '93 billion light-years');
});
test('the installed app keeps an up-to-date list of its files', async () => {
  const self = {}; new Function('self', fs.readFileSync(read('app-files.js'), 'utf8'))(self); assert.deepEqual(self.APP, await appFiles(), 'run: node tools/make-app.mjs');
});
test('crater cards name people in full', () => {
  assert.equal(origin({ name: 'Gale', km: 154, origin: 'Walter F.; Australian astronomer (1865-1945).' }), 'Named after Walter F. Gale, Australian astronomer (1865-1945).');
  assert.equal(origin({ name: 'Tycho', km: 85, origin: 'Tycho Brahe; Danish astronomer (1546-1601).' }), 'Named after Tycho Brahe, Danish astronomer (1546-1601).');
  assert.equal(origin({ name: 'Apollo 11', km: 0, origin: 'First people on the Moon, 1969' }), 'First people on the Moon, 1969.');
});
