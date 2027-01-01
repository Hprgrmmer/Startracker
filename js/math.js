// Small vector, angle and time-zone helpers. Directions are unit vectors [x, y, z].
// "J2000" vectors are equatorial; "local" vectors are east, north, up.
export const RAD = Math.PI / 180;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
export const angle = (a, b) => Math.acos(clamp(dot(a, b), -1, 1)) / RAD;

export const fromRaDec = (ra, dec) => [
  Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
export const toRaDec = v => [(Math.atan2(v[1], v[0]) / RAD + 360) % 360, Math.asin(clamp(v[2], -1, 1)) / RAD];
export const fromAzAlt = (az, alt) => [
  Math.cos(alt * RAD) * Math.sin(az * RAD), Math.cos(alt * RAD) * Math.cos(az * RAD), Math.sin(alt * RAD)];
export const toAzAlt = v => [(Math.atan2(v[0], v[1]) / RAD + 360) % 360, Math.asin(clamp(v[2], -1, 1)) / RAD];

// Row-major 3x3 matrix times vector.
export const apply = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
export const transpose = m => [0, 1, 2].map(i => [m[0][i], m[1][i], m[2][i]]);
export const mul = (a, b) => { const t = transpose(b); return a.map(r => t.map(c => dot(r, c))); };

// Piecewise-linear table lookup; rows are [x, ...values], x ascending.
export function table(rows, x) {
  if (x <= rows[0][0]) return rows[0].slice(1);
  for (let i = 1; i < rows.length; i++) if (x <= rows[i][0]) {
    const [a, b] = [rows[i - 1], rows[i]], t = (x - a[0]) / (b[0] - a[0]);
    return a.slice(1).map((v, j) => lerp(v, b[j + 1], t));
  }
  return rows.at(-1).slice(1);
}

const fmtCache = new Map();
function fmt(tz, opts, locale) {
  const key = tz + locale + JSON.stringify(opts);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat(locale, { timeZone: tz, ...opts }));
  return fmtCache.get(key);
}
// Text is English, but the clock follows the visitor's own 12/24-hour habit.
const locale = () => { const l = globalThis.navigator?.language ?? 'en-GB'; return l.startsWith('en') ? l : 'en-GB'; };
export const timeText = (ms, tz) => fmt(tz, { hour: 'numeric', minute: '2-digit' }, locale()).format(ms);
export const hourText = (ms, tz) => fmt(tz, { hour: 'numeric' }, locale()).format(ms).replace(/^(\d\d)$/, '$1:00');
export const dateText = (ms, tz, opts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => fmt(tz, opts, locale()).format(ms);

function parts(ms, tz) {
  const o = {};
  for (const p of fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }, 'en-GB').formatToParts(ms)) o[p.type] = p.value;
  return o;
}
/** Calendar date at a place, as YYYY-MM-DD. */
export const localDate = (ms, tz) => { const p = parts(ms, tz); return `${p.year}-${p.month}-${p.day}`; };
/** UTC milliseconds of local noon on a calendar date. */
export function localNoon(date, tz) {
  const want = Date.parse(date + 'T12:00:00Z');
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = parts(t, tz);
    t += want - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
  }
  return t;
}
export const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
