// Plans the guided tour: what is worth seeing on this night from this place, and when.
import { norm, clamp, dateText } from './math.js';
import { MIN, HOUR, DAY, track, solarLongitudeTime, limitingMagnitude } from './ephemeris.js';
import { conAt, fixed } from './objects.js';
import { SIGHTS, SHOWERS, planetText, moonText, showerText } from './stories.js';

const GAP = 12 * MIN;
const GROUP_LIMIT = { figure: 2, star: 2, cluster: 2, nebula: 1, galaxy: 1, north: 1, south: 1 };

/** Resolves a hand-written sight to something with a position. */
export function sightTarget(sight, cat) {
  const star = n => cat.stars.find(s => s.name === n);
  if (sight.stars) {
    const vs = sight.stars.map(n => star(n).v);
    const v = norm(vs.reduce((s, p) => s.map((x, i) => x + p[i]), [0, 0, 0]));
    const con = sight.con && cat.conById.get(sight.con);
    return { kind: 'group', id: sight.id, name: sight.title, vec: () => v, fov: sight.fov, con,
      lines: con ? [] : [[...vs, vs[0]]] };
  }
  const base = sight.star ? star(sight.star) ?? cat.stars.find(s => s.id === 'HIP ' + sight.alt)
    : sight.deep ? cat.deep.find(d => d.id === sight.deep) : cat.conById.get(sight.con);
  return sight.fov ? { ...base, fov: sight.fov } : base;
}

const between = (tr, a, b) => tr.filter(p => p.t >= a - 1 && p.t <= b + 1);
const highest = tr => tr.reduce((m, p) => p.alt > m.alt ? p : m);
/** First moment the target is comfortably up, or null if it never clears `floor`. */
function firstGood(tr, floor, want) {
  if (!tr.length) return null;
  const top = highest(tr);
  if (top.alt < floor) return null;
  return tr.find(p => p.alt >= Math.min(want, top.alt * .9));
}

export function planTour(night, cat, solar, { from = 0 } = {}) {
  if (night.kind === 'sunlit') return [];
  const { place } = night, tz = place.tz;
  const begin = a => Math.max(a, from);
  const south = place.lat < -10;
  const moon = solar.find(o => o.id === 'Moon');
  const mid = (night.dusk + night.dawn) / 2;
  const stops = [];

  // Planets and the Moon: always included when they clear the horizon haze.
  for (const o of solar) {
    if (o.kind !== 'planet' && o.kind !== 'moon') continue;
    const shallow = o.id === 'Venus' || o.kind === 'moon' ? 4 : o.id === 'Mercury' ? 6 : 8;
    const mag = o.kind === 'moon' ? -9 : o.light(mid).mag;
    const tr = track(night, o).filter(p => p.sun < Math.max(-shallow, night.lowest + .5) && p.t >= from && limitingMagnitude({ sunAlt: p.sun }) > mag);
    if (o.kind === 'moon' && o.light(mid).phase_fraction < .02) continue;
    const good = firstGood(tr, o.id === 'Mercury' ? 5 : 8, 22);
    if (!good) continue;
    const at = good.t, conName = conAt(cat, o.vec(at))?.name;
    stops.push({ id: o.id.toLowerCase(), target: o, at, az: good.az, kind: o.kind,
      ...(o.kind === 'moon' ? moonText(o, at, { tz }) : planetText(o, at, { tz, evening: at < mid, conName })) });
  }

  // A meteor shower near its peak, shown when its radiant stands highest in the dark.
  for (const s of SHOWERS) {
    const peak = solarLongitudeTime(s.lon, mid);
    if (!peak || mid < peak - s.before * DAY - DAY / 2 || mid > peak + s.after * DAY + DAY / 2) continue;
    const target = { kind: 'shower', id: s.id, name: s.name, vec: fixed(s.ra, s.dec), fov: 95 };
    const tr = between(track(night, target), begin(night.darkStart), night.darkEnd);
    if (night.lowest > -11 || !tr.length || highest(tr).alt < 15) continue;
    const top = highest(tr), m = track(night, moon).reduce((a, p) => Math.abs(p.t - top.t) < Math.abs(a.t - top.t) ? p : a);
    stops.push({ id: s.id, target, at: top.t, az: top.az, kind: 'shower',
      ...showerText(s, peak, mid, { tz, moonBright: m.alt > 0 && moon.light(top.t).phase_fraction > .4 }) });
    break;
  }

  // Fixed sights: the best of what the evening offers, varied in kind.
  const evening = begin(night.darkStart) + 4.5 * HOUR;
  const moonTrack = track(night, moon), moonLit = moon.light(mid).phase_fraction;
  const pool = [];
  for (const sight of SIGHTS) {
    const target = sightTarget(sight, cat);
    const all = track(night, target);
    const need = sight.faint ? -11 : target.kind === 'star' && target.mag < .3 ? -5 : -7; // Sun depth at which it shows
    const tr = between(all, begin(sight.faint ? night.darkStart : night.dusk), Math.min(evening, sight.faint ? night.darkEnd : night.dawn)).filter(p => p.sun <= need);
    const good = firstGood(tr, 17, 30);
    if (!good) continue;
    const moonUp = moonTrack.reduce((a, p) => Math.abs(p.t - good.t) < Math.abs(a.t - good.t) ? p : a).alt > 0;
    const wait = (good.t - begin(night.dusk)) / HOUR;
    const score = sight.score + clamp(highest(tr).alt, 0, 60) / 20 - wait * .5 - (sight.faint && moonUp ? moonLit * 5 : 0);
    pool.push({ sight, target, good, score, tr });
  }
  pool.sort((a, b) => b.score - a.score);
  const room = clamp(10 - stops.length, 4, 7), used = {};
  let picked = 0;
  for (const p of pool) {
    const g = p.sight.group;
    if (picked >= room || (used[g] ?? 0) >= GROUP_LIMIT[g]) continue;
    used[g] = (used[g] ?? 0) + 1; picked++;
    stops.push({ id: p.sight.id, target: p.target, at: p.good.t, az: p.good.az, kind: 'sight', sight: p.sight, title: p.sight.title, gear: p.sight.gear });
  }

  // Walk the night in order. Things ready at the same time go setting side first.
  const sweep = az => south ? (az - 270 + 360) % 360 : (270 - az + 360) % 360;
  const slot = t => Math.round(t / (20 * MIN));
  for (const s of stops) s.leaving = nearest(track(night, s.target), s.at + HOUR).alt < 9;
  stops.sort((a, b) => slot(a.at) - slot(b.at) || b.leaving - a.leaving || sweep(a.az) - sweep(b.az));
  let last = 0;
  const done = [];
  for (const s of stops) {
    const at = Math.max(s.at, last + GAP);
    const p = nearest(track(night, s.target), at);
    if (at > night.end || p.alt < 5) continue;
    last = s.at = at; s.alt = p.alt; s.az = p.az;
    if (s.sight) s.text = s.sight.text({ south, alt: p.alt, month: dateText(at, tz, { month: 'long' }), season: +night.date.slice(5, 7) });
    done.push(s);
  }
  return done;
}

/** Track value at a time, interpolated. */
export function nearest(tr, t) {
  const i = clamp(tr.findIndex(p => p.t >= t), 1, tr.length - 1), a = tr[i - 1], b = tr[i];
  const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
  let d = b.az - a.az; if (d > 180) d -= 360; if (d < -180) d += 360;
  return { t, alt: a.alt + (b.alt - a.alt) * k, az: (a.az + d * k + 360) % 360, sun: a.sun + (b.sun - a.sun) * k };
}
