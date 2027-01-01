// Turns a phone's motion sensors into a viewing direction: point the back of the phone at the sky.
import { RAD, clamp, cross, dot, norm } from './math.js';
import { G, H, DG, DH, EPOCH } from './wmm.js';

/** Degrees that magnetic north lies east of true north, from the World Magnetic Model. */
export function declination(lat, lon, year, km = 0) {
  const phi = clamp(lat, -89.99, 89.99) * RAD, lam = lon * RAD, t = clamp(year, 2025, 2030) - EPOCH;
  // Geodetic to geocentric, WGS 84.
  const a = 6378.137, e2 = .00669437999, N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const p = (N + km) * Math.cos(phi), z = (N * (1 - e2) + km) * Math.sin(phi), r = Math.hypot(p, z), psi = Math.asin(z / r) - phi;
  const c = z / r, s = p / r, P = [[1]], D = [[0]]; // Schmidt semi-normalised Legendre functions of colatitude, and derivatives
  let X = 0, Y = 0, Z = 0;
  for (let n = 1; n <= 12; n++) {
    P[n] = []; D[n] = [];
    for (let m = 0; m <= n; m++) {
      if (m === n) {
        const k = n === 1 ? 1 : Math.sqrt((2 * n - 1) / (2 * n));
        P[n][m] = k * s * P[n - 1][m - 1]; D[n][m] = k * (s * D[n - 1][m - 1] + c * P[n - 1][m - 1]);
      } else {
        const q = Math.sqrt(n * n - m * m), w = Math.sqrt((n - 1) ** 2 - m * m), P2 = P[n - 2]?.[m] ?? 0, D2 = D[n - 2]?.[m] ?? 0;
        P[n][m] = ((2 * n - 1) * c * P[n - 1][m] - w * P2) / q; D[n][m] = ((2 * n - 1) * (c * D[n - 1][m] - s * P[n - 1][m]) - w * D2) / q;
      }
      const i = n * (n + 1) / 2 + m, g = G[i] + t * DG[i], h = H[i] + t * DH[i], k = (6371.2 / r) ** (n + 2), C = Math.cos(m * lam), S = Math.sin(m * lam);
      X += k * (g * C + h * S) * D[n][m]; Y += k * m * (g * S - h * C) * P[n][m] / s; Z -= (n + 1) * k * (g * C + h * S) * P[n][m];
    }
  }
  return Math.atan2(Y, X * Math.cos(psi) - Z * Math.sin(psi)) / RAD;
}

/** Turns a local direction clockwise about the vertical, as a compass needle counts. */
export const swing = ([x, y, z], deg) => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return [x * c + y * s, y * c - x * s, z]; };

/**
 * Device axes in the sensor's east-north-up frame, from the W3C orientation angles.
 * f looks out of the back of the phone; r and u are screen right and up, allowing for screen rotation.
 */
export function deviceAxes(alpha, beta, gamma, screenAngle = 0) {
  const [a, b, g] = [alpha, beta, gamma].map(v => v * RAD), cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const x = [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG, -cB * sG], y = [-cB * sA, cA * cB, sB], z = [cA * sG + cG * sA * sB, sA * sG - cA * cG * sB, cB * cG];
  const c = Math.cos(screenAngle * RAD), s = Math.sin(screenAngle * RAD);
  return { f: z.map(v => -v), r: x.map((v, i) => v * c - y[i] * s), u: y.map((v, i) => v * c + x[i] * s), top: y };
}

const heading = v => Math.atan2(v[0], v[1]) / RAD;

export class Compass {
  trim = 0;      // the visitor's own correction, degrees
  magnetic = 0;  // declination at the place
  pose = null;   // smoothed { f, r, u }
  status = 'off'; // off, waiting, flat (hold level first), ready, relative (no compass)

  listen() {
    this.stop(); this.status = 'waiting'; this.goal = this.pose = null; this.north = null; this.sawAbsolute = false; this.began = performance.now();
    this.onAbsolute = e => { if (e.alpha != null) { this.sawAbsolute = true; this.read(e, 0); } };
    this.onPlain = e => {
      if (e.alpha == null || this.sawAbsolute) return;
      if (e.absolute === true) return this.read(e, 0);
      if (e.webkitCompassHeading != null) return this.readApple(e);
      if (performance.now() - this.began > 700) { this.noCompass = true; this.read(e, this.north ?? 0); }
    };
    addEventListener('deviceorientationabsolute', this.onAbsolute); addEventListener('deviceorientation', this.onPlain);
  }
  stop() {
    removeEventListener('deviceorientationabsolute', this.onAbsolute); removeEventListener('deviceorientation', this.onPlain);
    this.status = 'off'; this.pose = this.goal = null; this.noCompass = false; this.trim = 0;
  }

  /** iPhones give a free-floating alpha plus a compass heading for the top edge, which only makes sense while that edge is fairly level. */
  readApple(e) {
    const { top } = deviceAxes(e.alpha, e.beta, e.gamma), level = Math.hypot(top[0], top[1]);
    if (Math.abs(e.beta) < 70 && level > .35 && !(e.webkitCompassAccuracy < 0)) {
      const off = e.webkitCompassHeading - heading(top), v = [Math.sin(off * RAD), Math.cos(off * RAD)];
      this.samples = this.north == null ? 1 : Math.min(60, this.samples + 1);
      this.mean = this.north == null ? v : this.mean.map((m, i) => m + (v[i] - m) / this.samples);
      this.north = heading(this.mean);
    }
    if (this.north == null) { this.status = 'flat'; return; }
    this.read(e, this.north);
  }

  read(e, north) {
    const turn = globalThis.screen?.orientation?.angle ?? globalThis.orientation ?? 0;
    const axes = deviceAxes(e.alpha, e.beta, e.gamma, turn), by = this.noCompass ? north : north + this.magnetic;
    this.goal = { f: swing(axes.f, by), r: swing(axes.r, by), u: swing(axes.u, by) };
    this.status = this.noCompass ? 'relative' : 'ready';
  }

  /** Advances the smoothed pose; call once a frame. Small shakes are damped, big moves are followed quickly. */
  step(dt) {
    if (!this.goal) return null;
    const g = { f: swing(this.goal.f, this.trim), r: swing(this.goal.r, this.trim), u: swing(this.goal.u, this.trim) };
    if (!this.pose) return this.pose = g;
    const gap = Math.acos(clamp(dot(this.pose.f, g.f), -1, 1)) / RAD, k = 1 - Math.exp(-dt / (gap > 12 ? 50 : 130));
    if (gap > 90 || dot(this.pose.u, g.u) < 0) return this.pose = g;
    const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * k), f = norm(mix(this.pose.f, g.f)), r = norm(cross(f, mix(this.pose.u, g.u)));
    return this.pose = { f, r, u: cross(r, f) };
  }
}
