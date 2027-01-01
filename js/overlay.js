// Lines, names, markers, the Moon and meteors, drawn on a 2D canvas over the sky.
import { RAD, apply, clamp, dot, fromAzAlt, norm } from './math.js';
import { planetDisc, jupiterMoons } from './ephemeris.js';
import { starCode } from './objects.js';
import { bvColor } from './sky.js';
import { paintMoon, paintGlobe, hasGlobe, reach } from './eyepiece.js';

const ROSE = '#f2b5ab', ICE = '#a9bfe6', PALE = '#eef1fa';
const font = (px, w = 500, italic) => `${italic ? 'italic ' : ''}${w} ${px}px Ysabeau, "Gill Sans", sans-serif`;
const ECLIPTIC = Array.from({ length: 121 }, (_, i) => { const l = i * 3 * RAD, e = 23.4393 * RAD; return [Math.cos(l), Math.sin(l) * Math.cos(e), Math.sin(l) * Math.sin(e)]; });

export class Overlay {
  constructor(canvas, cat) {
    this.g = canvas.getContext('2d'); this.canvas = canvas; this.cat = cat;
    this.named = cat.stars.filter(s => s.name || s.desig);
    this.moonDisc = document.createElement('canvas'); this.meteors = []; this.hits = [];
  }

  /** A bright star through a big telescope: light spread by the optics, with the four spikes of a mirror's supports. */
  glow(star, p, view) {
    if (!p) return; const { g } = this, [x, y] = p, fade = clamp((.5 - view.fov) / .25, 0, 1), r = (6.6 - star.mag) * .011 / view.fov * view.span, c = bvColor(star.bv).map(k => Math.round(k * 255)).join(), full = k => `rgba(${c},${k * fade})`;
    const disc = g.createRadialGradient(x, y, 0, x, y, r); for (const [k, a] of [[0, .95], [.04, .6], [.12, .3], [.35, .11], [1, 0]]) disc.addColorStop(k, full(a)); g.fillStyle = disc; g.fillRect(x - r, y - r, r * 2, r * 2);
    for (const [dx, dy] of [[1, 0], [0, 1]]) { const line = g.createLinearGradient(x - dx * r, y - dy * r, x + dx * r, y + dy * r); line.addColorStop(0, full(0)); line.addColorStop(.5, full(.85)); line.addColorStop(1, full(0)); const w = Math.max(1, r * .006); g.fillStyle = line; g.beginPath(); g.moveTo(x - dx * r, y - dy * r); g.lineTo(x + dy * w, y + dx * w); g.lineTo(x + dx * r, y + dy * r); g.lineTo(x - dy * w, y - dx * w); g.fill(); }
  }

  draw(s) {
    const { g } = this, { view, show } = s;
    g.setTransform(s.dpr, 0, 0, s.dpr, 0, 0); g.clearRect(0, 0, view.w, view.h);
    this.boxes = s.keepOut.map(b => [...b]); this.hits = [];
    const dim = clamp((s.limit0 + .5) / 3.5, 0, 1); // lines fade out in twilight
    const at = v => { const w = apply(s.m, v); return w[2] < .035 ? null : view.project(w); };
    this.lit = s.photos?.some(p => p.strength > .5);
    const focus = s.target, lit = focus?.kind === 'constellation' ? focus : focus?.con?.lines ? focus.con : focus?.kind === 'star' ? this.cat.conById.get(focus.con) : null;
    g.lineCap = 'round'; g.lineJoin = 'round';

    for (const star of s.glow ?? []) this.glow(star, at(star.v), view);
    if (show.grid) this.grid(view, dim);
    if (show.ecliptic) {
      g.strokeStyle = ROSE; g.globalAlpha = .5; g.setLineDash([2, 7]); g.lineWidth = 1.2; this.path(ECLIPTIC.map(at)); g.setLineDash([]);
      const i = ECLIPTIC.findIndex((v, k) => k % 4 === 0 && view.visible(at(v), -90));
      if (i >= 0) { const p = at(ECLIPTIC[i]); this.label('Path of the Sun and planets', p[0] + 8, p[1] - 8, font(14, 500), ROSE, .85, 'left'); }
    }
    if (show.lines) for (const c of this.cat.constellations) if (c !== lit) {
      g.strokeStyle = ICE; g.globalAlpha = .30 * dim * (this.lit ? .4 : 1); g.lineWidth = 1; for (const l of c.lines) this.figure(l.map(at));
    }
    const figure = lit?.lines ?? focus?.lines;
    if (figure) { g.strokeStyle = ROSE; g.globalAlpha = .85 * Math.max(.5, dim) * (this.lit ? .35 : 1); g.lineWidth = 1.5; for (const l of figure) this.figure(l.map(at)); }
    g.globalAlpha = 1;

    this.glows(s, at, dim);
    this.sunAndMoon(s, at); this.planets(s, at); if (s.watching) this.pins(s, at);
    this.cardinals(view);

    // Names, most important first so that they win the free space.
    if (focus && focus.kind !== 'shower' && focus.kind !== 'group' && !s.photos?.some(p => p.id === focus.id && p.strength > .6) && !this.discs.has(focus.id)) this.marker(s, at(focus.vec(s.ms)), focus);
    for (const p of s.solar) if (p.kind === 'planet' && p !== focus && !this.discs.has(p.id)) {
      const q = at(p.vec(s.ms)); if (!view.visible(q) || p.light(s.ms).mag > s.limit) continue;
      this.hit(p, q, 16); this.label(p.name, q[0] + 11, q[1] + 5, font(16, 600), p.color, 1, 'left');
    }
    if (show.names) {
      const faintest = Math.min(s.limit - .6, clamp(1.75 + Math.log2(75 / view.fov) * 1.5, .3, 5.2));
      const code = Math.min(s.limit - .6, clamp(1 + Math.log2(36 / view.fov) * 2, -2, 5));
      for (const t of this.named) {
        if (t.mag > Math.max(faintest, code)) break;
        const label = t.name && t.mag <= faintest ? t.name : t.mag <= code ? starCode(t) : ''; if (!label || t === focus) continue;
        const q = at(t.v); if (!view.visible(q)) continue;
        this.label(label, q[0] + 9, q[1] + 5, font(14, 500), PALE, .78, 'left');
      }
    }
    if (show.figures) for (const c of this.cat.constellations) {
      if (c === focus) continue;
      if (view.fov > 120 && c.rank > 1 || view.fov > 60 && c.rank > 2) continue;
      const q = at(c.vec()); if (!view.visible(q, -20)) continue;
      if (this.label(c.name, q[0], q[1], font(17, 400, true), c === lit ? ROSE : ICE, (c === lit ? 1 : .72) * dim, 'center')) this.hit(c, q, 30);
    }
    if (s.pointing && focus) this.guideTo(s, focus);
    this.fly(s, at);
  }

  hit(target, p, r) { this.hits.push({ target, p, r }); }

  path(pts) { const { g } = this; g.beginPath(); let pen = false; for (const p of pts) { if (!p) pen = false; else { pen ? g.lineTo(...p) : g.moveTo(...p); pen = true; } } g.stroke(); }

  /** Constellation stick figure: each stroke stops short of the stars it joins. */
  figure(pts) {
    const { g } = this; g.beginPath();
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]; if (!a || !b) continue;
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.min(.3, 6 / d); if (d < 3 || d > 6000) continue;
      g.moveTo(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); g.lineTo(b[0] - (b[0] - a[0]) * t, b[1] - (b[1] - a[1]) * t);
    }
    g.stroke();
  }

  label(text, x, y, f, color, alpha, align) {
    const { g } = this; g.font = f; const w = g.measureText(text).width, x0 = align === 'center' ? x - w / 2 : x;
    const box = [x0 - 3, y - 14, x0 + w + 3, y + 5];
    if (this.boxes.some(b => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) return false;
    this.boxes.push(box); g.globalAlpha = alpha; g.textAlign = 'left';
    if (this.lit) { g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(10,18,38,.8)'; g.strokeText(text, x0, y); } // stays readable over a photograph
    g.fillStyle = color; g.fillText(text, x0, y); g.globalAlpha = 1;
    return true;
  }

  marker(s, p, t) {
    const { g } = this; if (!s.view.visible(p, 40)) return;
    if (t.kind === 'constellation') { this.label(t.name, p[0], p[1], font(22, 500, true), ROSE, 1, 'center'); return; }
    const r = Math.max(t.kind === 'moon' ? this.moonR + 9 : 17, t.size ? Math.min(150, t.size / 120 * RAD * s.view.k * 1.25) : 0);
    g.strokeStyle = ROSE; g.lineWidth = 1.6; g.globalAlpha = .95;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(p[0], p[1], r, i * Math.PI / 2 + .35, (i + 1) * Math.PI / 2 - .35); g.stroke(); }
    const name = t.name || starCode(t);
    this.label(name, p[0] + r + 8, p[1] + 6, font(20, 600), ROSE, 1, 'left') || this.label(name, p[0], p[1] + r + 22, font(20, 600), ROSE, 1, 'center');
  }

  /** While the phone is the camera: an arrow toward the target until it comes into view. */
  guideTo(s, t) {
    const { g } = this, { view } = s, w = apply(s.m, t.vec(s.ms)); if (w[2] < 0) return;
    const q = view.project(w), reach = view.span * .36;
    if (q && Math.hypot(q[0] - view.cx, q[1] - view.cy) < view.span * .42) return;
    const a = Math.atan2(-dot(w, view.u), dot(w, view.r)), x = view.cx + Math.cos(a) * reach, y = view.cy + Math.sin(a) * reach;
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = ROSE; g.beginPath(); g.moveTo(17, 0); g.lineTo(-9, -13); g.lineTo(-3, 0); g.lineTo(-9, 13); g.closePath(); g.fill(); g.restore();
    const text = `${t.name || starCode(t)}, ${Math.round(Math.acos(clamp(dot(w, view.f), -1, 1)) / RAD)}° away`;
    g.font = font(18, 600); g.textAlign = 'center'; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,18,38,.85)'; g.lineWidth = 5;
    g.strokeText(text, view.cx, view.cy + 6); g.fillStyle = ROSE; g.fillText(text, view.cx, view.cy + 6); g.textAlign = 'left';
  }

  /** Soft glows for nebulae, clusters and galaxies. */
  glows(s, at, dim) {
    const { g } = this, { view } = s;
    if (!s.watching) for (const d of this.cat.deep) {
      if (s.photos?.some(p => p.id === d.id && p.strength > .6)) { this.hit(d, at(d.vec()) ?? [-99, -99], 30); continue; } // the photograph speaks for itself
      const chosen = d.id === s.target?.id, q = at(d.vec()); if (!view.visible(q, 200)) continue;
      const R = d.size / 60 * RAD * view.k / 2, strength = clamp((s.limit0 + 1.2 - d.mag) / 4, 0, 1) * dim * (1 - (s.photos?.find(p => p.id === d.id)?.strength ?? 0));
      if (R > 2 && strength > 0 && d.type !== 'oc') {
        const c = d.type === 'sfr' ? '214,170,190' : d.type === 'gc' ? '240,225,195' : '205,212,235';
        g.save(); g.translate(...q); g.globalCompositeOperation = 'lighter';
        if (d.id === 'M31') { // long axis lies at position angle 35 degrees
          const n = at(norm(d.vec().map((x, i) => x + [0, 0, .01][i]))); if (n) g.rotate(Math.atan2(n[1] - q[1], n[0] - q[0]) - 35 * RAD); g.scale(1, .34);
        }
        const h = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.1);
        h.addColorStop(0, `rgba(${c},${.60 * strength})`); h.addColorStop(.18, `rgba(${c},${.30 * strength})`); h.addColorStop(.5, `rgba(${c},${.10 * strength})`); h.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = h; g.fillRect(-R * 1.1, -R * 1.1, R * 2.2, R * 2.2); g.restore();
      }
      if (chosen || !s.show.deep || d.mag > s.limit + 1.5 || (view.fov > 60 && d.mag > 4.1) || (view.fov > 30 && d.name === d.id)) continue;
      this.hit(d, q, 16);
      g.strokeStyle = ROSE; g.globalAlpha = .7; g.lineWidth = 1; g.setLineDash([2, 3]); g.beginPath(); g.arc(q[0], q[1], clamp(R, 5, 60), 0, 7); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      this.label(d.name, q[0] + clamp(R, 5, 60) + 6, q[1] + 5, font(14, 500), ROSE, .9, 'left');
    }
  }

  discs = new Map(); // planets big enough on screen to show their faces

  /** Once zoomed in far enough, planets stop being dots. */
  planets(s, at) {
    const { g } = this, { view } = s; this.discs.clear();
    for (const p of s.solar) if (p.kind === 'planet' && hasGlobe(p.id)) {
      if (view.fov > 4) break;
      const q = at(p.vec(s.ms)), R = q && planetDisc(p.id, s.ms).radius * RAD * view.k, half = R * reach(p.id); if (!q || R < 2.5 || !view.visible(q, half)) continue;
      const size = [64, 128, 256, 512, 1000].find(n => n >= half * 2 * s.dpr) ?? 1000, key = `${Math.round(s.ms / 12e4)}/${size}`, c = this.faces[p.id] ??= document.createElement('canvas');
      if (c.key !== key) { c.key = key; paintGlobe(c, size, p, s.ms, s.zenith); }
      const top = view.project(norm(apply(s.m, p.vec(s.ms)).map((x, i) => x + (i === 2 ? 1e-4 : 0))));
      g.save(); g.translate(...q); g.fillStyle = '#04070f'; g.globalAlpha = .9; g.beginPath(); g.arc(0, 0, R * 1.02, 0, 7); g.fill(); g.globalAlpha = 1; // covers the dot and its glow
      if (top) g.rotate(Math.atan2(top[0] - q[0], q[1] - top[1])); g.drawImage(c, -half, -half, half * 2, half * 2); g.restore();
      this.discs.set(p.id, R); this.hit(p, q, R + 8);
      if (p.id === 'Jupiter') for (const m of jupiterMoons(s.ms)) {
        const w = at(norm(p.vec(s.ms).map((x, i) => x + m.v[i] * planetDisc('Jupiter', s.ms).radius * RAD))); if (!view.visible(w)) continue;
        const off = Math.hypot(w[0] - q[0], w[1] - q[1]); if (off < R && dot(m.v, p.vec(s.ms)) > 0) continue;
        g.fillStyle = '#fff6e2'; g.beginPath(); g.arc(...w, Math.max(1.8, R * .026), 0, 7); g.fill(); this.label(m.name, w[0] + 8, w[1] + 5, font(14, 500), ICE, .9, 'left');
      }
    }
  }
  faces = {};

  /** Rings where the bright stars should be, for lining the map up with live video. */
  pins(s, at) {
    const { g } = this; g.strokeStyle = PALE; g.lineWidth = 1.3; g.globalAlpha = .8;
    for (const t of this.cat.stars) { if (t.mag > 2.6) break; const q = at(t.v); if (s.view.visible(q)) { g.beginPath(); g.arc(...q, 9 - t.mag * 1.5, 0, 7); g.stroke(); } }
    g.globalAlpha = 1;
  }

  sunAndMoon(s, at) {
    const { g } = this, moon = s.solar.find(o => o.id === 'Moon'), sun = s.solar.find(o => o.id === 'Sun');
    const q = at(moon.vec(s.ms)); this.moonR = clamp(.26 * RAD * s.view.k, 11, 6000);
    if (s.view.visible(q, this.moonR)) {
      const size = [64, 256, 512, 1400].find(n => n >= this.moonR * 2 * s.dpr) ?? 1400, key = `${Math.round(s.ms / 12e5)}/${size}`;
      if (this.moonKey !== key) { this.moonKey = key; paintMoon(this.moonDisc, size, moon, s.ms, s.zenith); }
      // The disc was painted with the zenith up; turn it to match the view.
      const top = s.view.project(norm(apply(s.m, moon.vec(s.ms)).map((x, i) => x + (i === 2 ? .01 : 0))));
      const R = this.moonR; g.save(); g.translate(...q); if (top) g.rotate(Math.atan2(top[0] - q[0], q[1] - top[1]));
      g.drawImage(this.moonDisc, -R, -R, 2 * R, 2 * R); g.restore();
      this.hit(moon, q, R + 8);
      this.boxes.push([q[0] - R, q[1] - R, q[0] + R, q[1] + R]);
      if (s.target !== moon) this.label('Moon', q[0] + R + 7, q[1] + 5, font(16, 600), PALE, 1, 'left');
    }
    const p = at(sun.vec(s.ms)); if (!s.view.visible(p)) return;
    g.fillStyle = '#fff6df'; g.beginPath(); g.arc(p[0], p[1], Math.max(9, .27 * RAD * s.view.k), 0, 7); g.fill();
    this.hit(sun, p, 16); this.label('Sun', p[0] + 16, p[1] + 5, font(16, 600), '#1b2747', 1, 'left');
  }

  cardinals(view) {
    for (const [i, n] of ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'].entries()) {
      const p = view.project(fromAzAlt(i * 45, view.fov > 120 ? -4 : -1.6)); if (!view.visible(p, 10)) continue;
      this.label(n, p[0], p[1] + 10, font(i % 2 ? 14 : 17, i % 2 ? 500 : 700), PALE, i % 2 ? .65 : .95, 'center');
    }
  }

  grid(view) {
    const { g } = this; g.strokeStyle = ICE; g.globalAlpha = .22; g.lineWidth = 1;
    for (const alt of [0, 10, 20, 30, 40, 50, 60, 70, 80]) this.path(Array.from({ length: 121 }, (_, i) => view.project(fromAzAlt(i * 3, alt))));
    for (let az = 0; az < 360; az += 30) this.path(Array.from({ length: 17 }, (_, i) => view.project(fromAzAlt(az, i * 5))));
    for (const alt of [30, 60]) for (let az = 15; az < 360; az += 90) { const p = view.project(fromAzAlt(az, alt)); if (view.visible(p)) this.label(`${alt}°`, p[0] + 3, p[1] - 3, font(13), ICE, .8, 'left'); }
  }

  /** Meteors stream away from the shower's radiant. */
  fly(s, at) {
    const { g } = this; if (s.target?.kind !== 'shower') { this.meteors = []; return; }
    const radiant = s.target.vec(), hub = at(radiant);
    if (s.view.visible(hub)) this.label('Radiant', hub[0], hub[1] + 4, font(16, 600), ROSE, .95, 'center');
    if (!s.twinkle) { // reduced motion: a still drawing of the streaks
      if (hub) for (let i = 0; i < 9; i++) this.streak(hub, i * .7 + .2, 90 + (i * 53) % 170, 50 + (i * 31) % 50, .7);
      return;
    }
    if (Math.random() < .022 && this.meteors.length < 4) this.meteors.push({ born: s.seconds, a: Math.random() * 7, d: 60 + Math.random() * 300, l: 90 + Math.random() * 150, life: .5 + Math.random() * .5 });
    this.meteors = this.meteors.filter(m => s.seconds - m.born < m.life);
    if (hub) for (const m of this.meteors) { const t = (s.seconds - m.born) / m.life; this.streak(hub, m.a, m.d + m.l * t, m.l * Math.min(t, .6), Math.sin(t * Math.PI)); }
  }
  streak([x, y], a, d, len, alpha) {
    const { g } = this, c = Math.cos(a), n = Math.sin(a), A = [x + c * (d - len), y + n * (d - len)], B = [x + c * d, y + n * d];
    const h = g.createLinearGradient(...A, ...B); h.addColorStop(0, 'rgba(200,225,255,0)'); h.addColorStop(1, `rgba(255,255,255,${alpha})`);
    g.strokeStyle = h; g.lineWidth = 1.8; g.beginPath(); g.moveTo(...A); g.lineTo(...B); g.stroke();
  }

  /** What is at a screen point: markers first, then stars, then the constellation there. */
  pick(x, y, s, conAt) {
    let best, bd = 1e9;
    for (const h of this.hits) { const d = Math.hypot(h.p[0] - x, h.p[1] - y); if (d < h.r + 6 && d - h.r < bd) { bd = d - h.r; best = h.target; } }
    if (best && best.kind !== 'constellation') return best;
    let star, sd = 18;
    const aim = s.view.unproject(x, y), lim = Math.cos(8 * RAD);
    for (const t of this.cat.stars) {
      if (t.mag > s.limit - .3) break;
      const w = apply(s.m, t.v); if (w[2] < 0 || dot(w, aim) < lim && s.view.fov < 120) continue;
      const p = s.view.project(w); if (!p) continue;
      const d = Math.hypot(p[0] - x, p[1] - y) + Math.max(0, t.mag) * 1.6; if (d < sd) { sd = d; star = t; }
    }
    if (star) return star;
    if (best) return best;
    return aim[2] > 0 ? conAt(aim) : null;
  }
}
