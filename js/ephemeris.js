// Where everything is, and when the night begins and ends. Wraps astronomy-engine.
import * as A from '../vendor/astronomy.js';
import { RAD, apply, norm, toAzAlt, localNoon, localDate, addDays, table, clamp } from './math.js';

export const PLANETS = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
export const MIN = 60e3, HOUR = 36e5, DAY = 864e5;
const T = ms => A.MakeTime(new Date(ms));

export const observer = place => new A.Observer(place.lat, place.lon, 0);

/** Rotation from J2000 equatorial to local east-north-up, as rows. */
export function skyMatrix(ms, obs) {
  const { rot } = A.Rotation_EQJ_HOR(T(ms), obs); // x north, y west, z up; rot[col][row]
  return [[-rot[0][1], -rot[1][1], -rot[2][1]], [rot[0][0], rot[1][0], rot[2][0]], [rot[0][2], rot[1][2], rot[2][2]]];
}

/** Apparent J2000 direction of a solar-system body seen from the place. */
export function bodyVector(body, ms, obs) {
  const { x, y, z } = A.Equator(body, T(ms), obs, false, true).vec;
  return norm([x, y, z]);
}
export const illumination = (body, ms) => A.Illumination(body, T(ms));
export const constellationOf = (ra, dec) => A.Constellation(ra / 15, dec);
export const sunAltitude = (ms, obs) => toAzAlt(apply(skyMatrix(ms, obs), bodyVector('Sun', ms, obs)))[1];
export const moonPhase = ms => A.MoonPhase(T(ms)); // 0 new, 90 first quarter, 180 full
export const nextPhase = (deg, ms) => A.SearchMoonPhase(deg, T(ms), 40).date.getTime();

export function riseSet(body, ms, obs, dir, days = 1) {
  return A.SearchRiseSet(body, obs, dir, T(ms), days)?.date.getTime() ?? null;
}

/** Nearest opposition of an outer planet within `days` of ms, or null. */
export function opposition(body, ms, days = 60) {
  const t = A.SearchRelativeLongitude(body, 0, T(ms - days * DAY)).date.getTime();
  return Math.abs(t - ms) <= days * DAY ? t : null;
}

/** When the Sun reaches a J2000 ecliptic longitude, near ms (within 15 days either side). */
export function solarLongitudeTime(lon, ms) {
  const year = 2000 + (ms - Date.UTC(2000, 0, 1)) / (365.25 * DAY);
  const ofDate = (lon + .01396 * (year - 2000) + 360) % 360;
  return A.SearchSunLongitude(ofDate, T(ms - 15 * DAY), 30)?.date.getTime() ?? null;
}

/** Jupiter's big moons as offsets in Jupiter radii, J2000 axes, light-time corrected. */
export function jupiterMoons(ms) {
  const g = A.GeoVector('Jupiter', T(ms), true);
  const light = Math.hypot(g.x, g.y, g.z) * 499.005e3;
  const m = A.JupiterMoons(T(ms - light));
  const k = A.KM_PER_AU / A.JUPITER_EQUATORIAL_RADIUS_KM;
  return [['Io', m.io], ['Europa', m.europa], ['Ganymede', m.ganymede], ['Callisto', m.callisto]]
    .map(([name, v]) => ({ name, v: [v.x * k, v.y * k, v.z * k] }));
}
export function pole(body, ms) { const n = A.RotationAxis(body, T(ms)).north; return [n.x, n.y, n.z]; }
const RADIUS = { Mercury: 2440, Venus: 6052, Mars: 3396, Jupiter: 71492, Saturn: 60268 }; // equatorial, km
/** How big a planet looks, and how it's turned towards us: J2000 axes of its pole, prime meridian and 90 degrees east, light-time corrected. */
export function planetDisc(body, ms) {
  const g = A.GeoVector(body, T(ms), true), d = Math.hypot(g.x, g.y, g.z), a = A.RotationAxis(body, T(ms - d * 499.005e3)), N = [a.north.x, a.north.y, a.north.z];
  const Q = norm([-N[1], N[0], 0]), R = [N[1] * Q[2] - N[2] * Q[1], N[2] * Q[0] - N[0] * Q[2], N[0] * Q[1] - N[1] * Q[0]], w = a.spin * Math.PI / 180;
  const X = Q.map((q, i) => q * Math.cos(w) + R[i] * Math.sin(w)), Y = Q.map((q, i) => R[i] * Math.cos(w) - q * Math.sin(w));
  return { radius: Math.asin(RADIUS[body] / (d * A.KM_PER_AU)) * 180 / Math.PI, N, X, Y };
}
export const libration = ms => A.Libration(T(ms));
/** Direction from a body to the Sun, J2000. */
export function sunFrom(body, ms) {
  const s = A.GeoVector('Sun', T(ms), true), b = A.GeoVector(body, T(ms), true);
  return norm([s.x - b.x, s.y - b.y, s.z - b.z]);
}

/** The night that is under way, or the next one to come: its evening's calendar date. */
export function tonightDate(ms, place) {
  const today = localDate(ms, place.tz), yesterday = addDays(today, -1);
  const last = nightOf(yesterday, place);
  return last.sunrise && ms < last.darkEnd - 30 * MIN ? yesterday : today;
}

/**
 * One night at one place: sunset, sunrise, the usefully dark span, and the sky's
 * orientation sampled every ten minutes.
 */
export function nightOf(date, place) {
  const obs = observer(place), noon = localNoon(date, place.tz);
  const sunset = riseSet('Sun', noon, obs, -1, 1);
  let sunrise = sunset && riseSet('Sun', sunset + MIN, obs, 1, 1);
  const noonAlt = sunAltitude(noon, obs);
  const kind = sunset && sunrise ? 'normal' : noonAlt > 0 && !sunset ? 'sunlit' : 'dark';
  const start = kind === 'normal' ? sunset - 35 * MIN : noon;
  const end = kind === 'normal' ? sunrise + 35 * MIN : noon + DAY;
  const n = Math.max(2, Math.ceil((end - start) / (10 * MIN)));
  const samples = Array.from({ length: n + 1 }, (_, i) => {
    const t = start + (end - start) * i / n, m = skyMatrix(t, obs);
    return { t, m, sun: toAzAlt(apply(m, bodyVector('Sun', t, obs)))[1] };
  });
  const lowest = Math.min(...samples.map(s => s.sun));
  // As dark as this night gets, up to the given Sun depth.
  const span = depth => {
    const limit = Math.max(-depth, lowest + .4);
    const ok = samples.filter(s => s.sun <= limit);
    return ok.length ? [ok[0].t, ok.at(-1).t] : [start, end];
  };
  const [dusk, dawn] = span(8), [darkStart, darkEnd] = span(16);
  return { date, place, obs, kind, sunset, sunrise, start, end, samples, lowest, dusk, dawn, darkStart, darkEnd };
}

/** Altitude of a target through the night: [{t, alt, az, sun}]. */
export const track = (night, target) => night.samples.map(s => {
  const [az, alt] = toAzAlt(apply(s.m, target.vec(s.t)));
  return { t: s.t, alt, az, sun: s.sun };
});

/** Rise, highest and set within the night, interpolated from a track. */
export function events(tr) {
  const H = -.57, out = { rise: null, set: null };
  for (let i = 1; i < tr.length; i++) {
    const [a, b] = [tr[i - 1], tr[i]];
    const t = a.t + (b.t - a.t) * (H - a.alt) / (b.alt - a.alt);
    if (a.alt < H && b.alt >= H) out.rise ??= t;
    if (a.alt >= H && b.alt < H) out.set = t;
  }
  out.top = tr.reduce((m, p) => p.alt > m.alt ? p : m);
  return out;
}

/** Faintest star visible, from Sun depth, moonlight, site and zoom (fov, in degrees across a 700-pixel view). */
export function limitingMagnitude({ sunAlt, moonAlt = -90, moonLit = 0, site = 6.4, fov = 60 }) {
  const [twilight] = table([[-17, 6.6], [-12, 4.9], [-8, 2.6], [-5, .2], [-2, -2], [0, -3.5], [6, -5]], sunAlt);
  const moon = moonAlt > 0 ? 1.7 * moonLit ** 1.5 * Math.min(1, moonAlt / 20 + .3) : 0;
  const zoom = Math.max(-1.4, Math.min(4, Math.log2(60 / fov)) * (fov < 60 ? .7 : .55));
  return Math.min(site - moon, twilight) + zoom;
}
