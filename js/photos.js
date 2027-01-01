// Real telescope photographs, pinned to their true place and size in the sky.
import { RAD, clamp, cross, dot, norm, fromRaDec, toRaDec } from './math.js';

/** Sky east, north and centre directions (J2000) for a north-up photograph. */
export function frameAt(ra, dec) { const c = fromRaDec(ra, dec), e = norm(cross([0, 0, 1], c)); return [e, cross(c, e), c]; }

/** Where a J2000 direction falls on a gnomonic photograph `fov` degrees wide: [0,0] top left to [1,1], or null behind it. */
export function place([e, n, c], fov, v) {
  const d = dot(v, c); if (d <= 0) return null; const w = 2 * Math.tan(fov * RAD / 2);
  return [.5 - dot(v, e) / d / w, .5 - dot(v, n) / d / w]; // east is left, as you look up
}

/** How strongly a photograph shows: nothing in wide views, full once it fills a good part of the screen. */
export const fade = (fov, photoFov) => { const x = clamp((photoFov * 9 - fov) / (photoFov * 6), 0, 1); return x * x * (3 - 2 * x); };

const SURVEY = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits';
export const surveyUrl = (ra, dec, fov, size = 1024) => `${SURVEY}?${new URLSearchParams({ hips: 'CDS/P/DSS2/color', ra: ra.toFixed(5), dec: dec.toFixed(5), fov: fov.toFixed(4), width: size, height: size, projection: 'TAN', coordsys: 'icrs', format: 'jpg' })}`;

export class Photos {
  constructor(list, base, { online = false } = {}) {
    this.list = list.map(p => ({ ...p, frame: frameAt(p.ra, p.dec), url: new URL(p.file, base).href })); this.online = online; this.live = null;
  }
  get(id) { return this.list.find(p => p.id === id); }

  /** Photographs to draw for a view centred on the J2000 direction `c`. Starts loading whatever is missing. */
  visible(c, fov) {
    const near = p => Math.acos(clamp(dot(p.frame[2], c), -1, 1)) / RAD < p.fov * .71 + fov;
    const out = this.list.filter(p => fov < p.fov * 9 && near(p)).sort((a, b) => b.fov - a.fov);
    if (this.live && fov < this.live.fov * 3 && near(this.live)) out.unshift(this.live);
    for (const p of out) this.load(p);
    return out.filter(p => p.image).map(p => ({ ...p, source: p, strength: p === this.live ? 1 : fade(fov, p.fov) }));
  }
  load(p) {
    if (p.asked) return p.asked;
    return p.asked = fetch(p.url).then(r => r.ok ? r.blob() : Promise.reject(new Error(`${p.id}: ${r.status}`))).then(createImageBitmap)
      .then(img => { p.image = img; this.onchange?.(); return true; }, e => { console.warn('Photograph not loaded.', e.message); return false; });
  }
  /** Zoomed in where there's no photograph on file: ask the sky survey for that patch, once the view has settled. */
  settle(c, fov) {
    if (!this.online) return;
    const [ra, dec] = toRaDec(c), key = `${ra.toFixed(2)} ${dec.toFixed(2)} ${fov.toFixed(1)}`;
    const covered = [this.live, ...this.list].some(p => p && fov > p.fov * .25 && fov < p.fov * 1.6 && Math.acos(clamp(dot(p.frame[2], c), -1, 1)) / RAD < p.fov * .3);
    if (fov > 5 || covered) { this.key = null; clearTimeout(this.timer); return; }
    if (key === this.key) return; this.key = key; clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      const f = Math.max(.15, fov * 1.9), p = { id: 'survey', ra, dec, fov: f, frame: frameAt(ra, dec), url: surveyUrl(ra, dec, f) };
      if (await this.load(p)) { this.live = p; this.failed = 0; this.onchange?.(); }
      else if (++this.failed > 1) this.online = false; // offline or refused: stop asking
    }, 700);
  }
  failed = 0;
}
