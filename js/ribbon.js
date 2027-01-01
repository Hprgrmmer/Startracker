// The night ribbon: sunset to sunrise in the sky's own colours. Drag it to change the time.
// The curve is how high the selected object climbs; the dots are tour stops.
import { clamp, table, timeText, hourText } from './math.js';
import { SKY } from './sky.js';
import { HOUR, MIN } from './ephemeris.js';

const TOP = 26, FOOT = 24;

export class Ribbon {
  constructor(el, onTime) {
    this.el = el; this.canvas = el.querySelector('canvas'); this.clock = el.querySelector('output');
    const at = e => { const b = el.getBoundingClientRect(); onTime(this.time(clamp((e.clientX - b.left) / b.width, 0, 1))); };
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); this.held = true; at(e); });
    el.addEventListener('pointermove', e => this.held && at(e));
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { this.held = false; });
    el.addEventListener('keydown', e => {
      const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -60, PageUp: 60 }[e.key];
      const to = step ? this.ms + step * MIN : e.key === 'Home' ? this.night.start : e.key === 'End' ? this.night.end : null;
      if (to !== null) { e.preventDefault(); onTime(clamp(to, this.night.start, this.night.end)); }
    });
    new ResizeObserver(() => this.paint()).observe(el);
  }
  time(k) { return this.night.start + k * (this.night.end - this.night.start); }
  x(t, w) { return (t - this.night.start) / (this.night.end - this.night.start) * w; }

  set(o) { Object.assign(this, o); this.paint(); }

  move(ms) {
    this.ms = ms; if (!this.night) return;
    const w = this.el.clientWidth, x = this.x(ms, w), text = timeText(ms, this.night.place.tz);
    this.clock.textContent = text; this.clock.style.left = clamp(x, 30, w - 30) + 'px';
    this.el.setAttribute('aria-valuenow', Math.round(x / w * 1000)); this.el.setAttribute('aria-valuetext', text);
    this.hand(x);
  }

  paint() {
    if (!this.night) return;
    const w = this.el.clientWidth, h = this.el.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), tz = this.night.place.tz;
    const base = this.base = document.createElement('canvas'); base.width = w * dpr; base.height = h * dpr;
    const g = base.getContext('2d'); g.scale(dpr, dpr);
    const H = h - TOP - FOOT, css = (c, k) => `rgb(${c.map(v => Math.round(255 * Math.min(1, v * k + .02))).join()})`;
    g.save(); g.beginPath(); g.roundRect(0, TOP, w, H, 7); g.clip();
    const zen = g.createLinearGradient(0, 0, w, 0), hor = g.createLinearGradient(0, 0, w, 0);
    for (const s of this.night.samples) {
      const c = table(SKY, s.sun), k = clamp(this.x(s.t, 1), 0, 1);
      zen.addColorStop(k, css(c.slice(0, 3), 1.15)); hor.addColorStop(k, css(c.slice(3), 1));
    }
    g.fillStyle = hor; g.fillRect(0, TOP, w, H);
    for (let y = 0; y < H; y++) { g.globalAlpha = (1 - y / H) ** .8; g.fillStyle = zen; g.fillRect(0, TOP + y, w, 1); }
    g.globalAlpha = 1;
    if (this.curve) { // 0 to 90 degrees from foot to top
      const pts = this.curve.map(p => [this.x(p.t, w), TOP + H - clamp(p.alt, -3, 90) / 90 * H]);
      g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p));
      g.strokeStyle = '#f2b5ab'; g.lineWidth = 2; g.stroke();
      g.lineTo(w, TOP + H + 9); g.lineTo(0, TOP + H + 9); g.fillStyle = 'rgba(242,181,171,.16)'; g.fill();
    }
    g.restore();
    // Hours, thinned to fit; sunset and sunrise are named when there is room.
    g.font = '500 14px Ysabeau, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#b7c6e6';
    const perHour = w / ((this.night.end - this.night.start) / HOUR), every = perHour > 62 ? 1 : perHour > 31 ? 2 : perHour > 20 ? 3 : 4, y = h - 7;
    const taken = [];
    const say = (t, text, c = '#b7c6e6') => { const hw = g.measureText(text).width / 2, x = clamp(this.x(t, w), hw, w - hw); if (taken.some(q => Math.abs(q[0] - x) < q[1] + hw + 8)) return; taken.push([x, hw]); g.fillStyle = c; g.fillText(text, x, y); };
    if (this.night.sunset) { say(this.night.sunset, w > 700 ? 'Sunset ' + timeText(this.night.sunset, tz) : 'Sunset', '#f2b5ab'); say(this.night.sunrise, w > 700 ? 'Sunrise ' + timeText(this.night.sunrise, tz) : 'Sunrise', '#f2b5ab'); }
    const first = Math.ceil(this.night.start / HOUR) * HOUR;
    let n = 0;
    for (let t = first; t < this.night.end; t += HOUR, n++) {
      const x = this.x(t, w); g.fillStyle = 'rgba(183,198,230,.45)'; g.fillRect(x, TOP + H, 1, 4);
      if (n % every === 0) say(t, hourText(t, tz));
    }
    for (const s of this.stops ?? []) {
      const x = this.x(s.at, w), on = s.id === this.current;
      g.beginPath(); g.arc(x, TOP + H - 7, on ? 5 : 3, 0, 7); g.fillStyle = on ? '#f2b5ab' : '#eef1fa'; g.fill();
    }
    this.canvas.width = base.width; this.canvas.height = base.height; this.dpr = dpr;
    if (this.ms) this.move(this.ms);
  }

  hand(x) {
    if (!this.base) return;
    const g = this.canvas.getContext('2d'), h = this.canvas.height / this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.canvas.width, this.canvas.height); g.drawImage(this.base, 0, 0);
    g.scale(this.dpr, this.dpr); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(clamp(x, 1.25, this.canvas.width / this.dpr - 1.25) - 1.25, TOP - 2, 2.5, h - TOP - FOOT + 6, 1.25); g.fill();
  }
}
