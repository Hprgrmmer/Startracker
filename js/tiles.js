// Huge maps cut into tiles (the HiPS standard): the whole sky, or a planet's surface, loaded piece by piece as you zoom.
// The sphere is split into 12 diamonds (HEALPix), and each tile into four at the next level.
import { dot, norm } from './math.js';

const ROW = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4], COL = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];
/** Unit vector at (x, y), each 0 to 1, inside one of the 12 base diamonds. */
export function facePoint(face, x, y) {
  const j = ROW[face] - x - y, n = j < 1 ? j : j > 3 ? 4 - j : 1, z = j < 1 ? 1 - n * n / 3 : j > 3 ? n * n / 3 - 1 : (2 - j) * 2 / 3;
  const phi = n > 1e-12 ? Math.PI / 4 * (COL[face] * n + x - y) / n : 0;
  const s = j < 1 || j > 3 ? n * Math.sqrt((2 - n * n / 3) / 3) : Math.sqrt(1 - z * z); // keeps precision at the poles
  return [s * Math.cos(phi), s * Math.sin(phi), z];
}
/** Base diamond, and lower corner and side within it, of a tile. */
export function tileBox(order, pix) {
  const n = 4 ** order, face = Math.floor(pix / n); let k = pix % n, x = 0, y = 0;
  for (let b = 0; b < order; b++) { x += (k & 1) * 2 ** b; y += ((k >> 1) & 1) * 2 ** b; k = Math.floor(k / 4); }
  const size = 1 / 2 ** order; return { face, x: x * size, y: y * size, size };
}
const shapes = new Map();
/** A tile's middle, and the cosine and angle of a circle around it that holds all of it. */
export function tileShape(order, pix) {
  const key = order * 1e9 + pix; let s = shapes.get(key); if (s) return s;
  const { face, x, y, size } = tileBox(order, pix), mid = facePoint(face, x + size / 2, y + size / 2);
  const r = Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => { const p = facePoint(face, x + a * size, y + b * size); return Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]); }));
  s = { mid, r: 2 * Math.asin(Math.min(1, r / 2)) * 1.02 }; if (shapes.size > 6000) shapes.clear(); shapes.set(key, s); return s;
}
/** Walks down from the base diamonds. `look(shape, order, pix)` says: false to skip, true to use this tile, or null to split it. */
export function leaves(look, top = 9) {
  const out = [], go = (o, p) => { const v = look(tileShape(o, p), o, p); if (v === false) return; if (v || o >= top) out.push([o, p]); else for (let i = 0; i < 4; i++) go(o + 1, p * 4 + i); };
  for (let f = 0; f < 12; f++) go(0, f); return out;
}

export class Tiles {
  /** `url(order, pix)`, levels `min` to `max`. `base` is another Tiles to fall back on, such as a coarse set that's always at hand. */
  constructor(gl, { url, min = 3, max, base = null, limit = 260 }) {
    Object.assign(this, { gl, url, min, max, base, limit }); this.held = new Map(); this.busy = 0; this.queue = []; this.failed = 0;
  }
  /** The best picture on hand covering a tile: { tex, u, v, s } with the part of it to use. Asks for the exact one. */
  find(order, pix, turn) {
    if (order > this.max) { const d = order - this.max, k = 4 ** d, up = this.find(this.max, Math.floor(pix / k), turn); return up && part(up, pix % k, d); }
    if (order >= this.min) {
      const own = this.ask(order, pix, turn); if (own.tex) { own.turn = turn; return { tex: own.tex, u: 0, v: 0, s: 1, exact: true }; }
      for (let d = 1; order - d >= this.min; d++) { const k = 4 ** d, t = this.held.get(key(order - d, Math.floor(pix / k))); if (t?.tex) { t.turn = turn; return part({ tex: t.tex, u: 0, v: 0, s: 1 }, pix % k, d); } }
    }
    const b = this.base?.find(order, pix, turn); return b && { ...b, exact: false };
  }
  ask(order, pix, turn) {
    const k = key(order, pix); let t = this.held.get(k); if (!t) { this.held.set(k, t = { order, pix, url: this.url(order, pix), k }); this.queue.push(t); }
    t.wanted = turn; this.pump(turn); return t;
  }
  pump(turn) {
    while (this.busy < 8 && this.queue.length && this.failed < 12) {
      const t = this.queue.pop(); if (turn - t.wanted > 40) { this.held.delete(t.k); continue; } // scrolled past before its turn came
      this.busy++;
      fetch(t.url).then(r => r.ok ? r.blob() : r.status === 404 ? null : Promise.reject(new Error(r.status))).then(b => b && createImageBitmap(b, { premultiplyAlpha: 'none' }))
        .then(img => { this.failed = 0; if (img) { t.tex = this.upload(img); this.onchange?.(); } }, () => { this.failed++; setTimeout(() => this.held.delete(t.k), 2e4); })
        .finally(() => { this.busy--; this.trim(); this.pump(this.now ?? turn); });
    }
    this.now = turn;
  }
  upload(img) {
    const { gl } = this, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); img.close?.(); return tex;
  }
  trim() {
    if (this.held.size < this.limit) return;
    const old = [...this.held.values()].filter(t => t.tex && t.order > this.min).sort((a, b) => a.wanted - b.wanted).slice(0, this.limit / 4);
    for (const t of old) if (this.now - t.wanted > 30) { this.gl.deleteTexture(t.tex); this.held.delete(t.k); }
  }
}
const key = (o, p) => o * 1e10 + p;
/** Narrows a picture to one descendant tile. Tiles are stored with y across and x down. */
function part(t, sub, d) { const { x, y } = tileBox(d, sub); return { tex: t.tex, u: t.u + y * t.s, v: t.v + x * t.s, s: t.s / 2 ** d, exact: false }; }
/** Picture coordinates of (x, y) inside its tile. */
export const pictureAt = (t, x, y) => [t.u + y * t.s, t.v + x * t.s];
export const hips = (root, ext = 'jpg') => (o, p) => `${root}/Norder${o}/Dir${Math.floor(p / 1e4) * 1e4}/Npix${p}.${ext}`;
