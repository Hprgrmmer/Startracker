// The camera: a stereographic projection of the sky around a viewing direction.
import { RAD, clamp, cross, dot, fromAzAlt, toAzAlt } from './math.js';

export class View {
  az = 180; alt = 90; fov = 200;
  w = 1; h = 1; cx = .5; cy = .5; span = 1; // CSS pixels; span = usable short side

  flat = false; // straight-line (camera lens) projection, to match live video
  pose = null; // { f, r, u } from a phone's sensors, in place of az and alt

  update() {
    this.k = this.span / 2 / (2 * Math.tan(this.fov * RAD / 4)); // pixels per radian at the centre
    if (this.pose) { Object.assign(this, this.pose); [this.az, this.alt] = toAzAlt(this.f); return; }
    this.alt = clamp(this.alt, -5, 90);
    this.az = (this.az + 360) % 360;
    this.f = fromAzAlt(this.az, this.alt);
    this.r = [Math.cos(this.az * RAD), -Math.sin(this.az * RAD), 0];
    this.u = cross(this.r, this.f);
  }
  /** Local direction to screen [x, y], or null behind the viewer. */
  project(v) {
    const d = dot(v, this.f);
    if (d < (this.flat ? .1 : -.85)) return null;
    const s = (this.flat ? 1 / d : 2 / (1 + d)) * this.k;
    return [this.cx + s * dot(v, this.r), this.cy - s * dot(v, this.u)];
  }
  unproject(x, y) {
    const a = (x - this.cx) / this.k, b = (this.cy - y) / this.k, q = a * a + b * b;
    const d = this.flat ? 1 / Math.sqrt(1 + q) : (4 - q) / (4 + q), s = this.flat ? d : 4 / (4 + q);
    return [0, 1, 2].map(i => d * this.f[i] + s * (a * this.r[i] + b * this.u[i]));
  }
  visible(p, pad = 0) { return p && p[0] > -pad && p[1] > -pad && p[0] < this.w + pad && p[1] < this.h + pad; }
}
