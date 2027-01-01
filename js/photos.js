// Real telescope photographs, pinned to their true place and size in the sky.
import { RAD, clamp, cross, dot, norm, fromRaDec } from './math.js';

/** Sky east, north and centre directions (J2000) for a north-up photograph. */
export function frameAt(ra, dec) { const c = fromRaDec(ra, dec), e = norm(cross([0, 0, 1], c)); return [e, cross(c, e), c]; }

/** Where a J2000 direction falls on a gnomonic photograph `fov` degrees wide: [0,0] top left to [1,1], or null behind it. */
export function place([e, n, c], fov, v) {
  const d = dot(v, c); if (d <= 0) return null; const w = 2 * Math.tan(fov * RAD / 2);
  return [.5 - dot(v, e) / d / w, .5 - dot(v, n) / d / w]; // east is left, as you look up
}

/** How strongly a photograph shows: nothing in wide views, full once it fills a good part of the screen. */
export const fade = (fov, photoFov) => { const x = clamp((photoFov * 9 - fov) / (photoFov * 6), 0, 1); return x * x * (3 - 2 * x); };

export class Photos {
  constructor(list, base) {
    this.list = list.map(p => ({ ...p, frame: frameAt(p.ra, p.dec), url: new URL(p.file, base).href }));
  }
  /** The closest look on file at an object, and its telescope's name. */
  best(id) { return this.list.filter(p => p.id === id).sort((a, b) => a.fov - b.fov)[0]; }

  /** Photographs to draw for a view centred on the J2000 direction `c`. Starts loading whatever is missing. `wide` is how far the sky survey already fills the view, which the older photographs then needn't. */
  visible(c, fov, wide = 0) {
    const near = p => Math.acos(clamp(dot(p.frame[2], c), -1, 1)) / RAD < p.fov * .71 + fov;
    const out = this.list.filter(p => fov < p.fov * 9 && near(p)).sort((a, b) => b.fov - a.fov);
    for (const p of out) this.load(p);
    return out.filter(p => p.image).map(p => ({ ...p, source: p, strength: fade(fov, p.fov) * (p.by ? 1 : 1 - wide) }));
  }
  load(p) {
    if (p.asked) return p.asked;
    return p.asked = fetch(p.url).then(r => r.ok ? r.blob() : Promise.reject(new Error(`${p.id}: ${r.status}`))).then(createImageBitmap)
      .then(img => { p.image = img; this.onchange?.(); return true; }, e => { console.warn('Photograph not loaded.', e.message); return false; });
  }
  /** Is a star bright enough to burn out a survey's picture within `r` degrees? */
  dazzled(c, r) { return this.glare.some(s => dot(s.v, c) > Math.cos(r * RAD)); }
  /** The bright stars within `r` degrees. */
  beside(c, r) { return this.glare.filter(s => dot(s.v, c) > Math.cos(r * RAD)); }
  glare = [];
}
