import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCatalog, solarSystem } from '../js/objects.js';
import { HOUR, MIN, skyMatrix, nightOf, tonightDate, track, events, observer, opposition, limitingMagnitude } from '../js/ephemeris.js';
import { planTour, sightTarget, nearest } from '../js/tour.js';
import { SIGHTS, whereToLook } from '../js/stories.js';
import { View } from '../js/view.js';
import { apply, toAzAlt, fromAzAlt, angle, localNoon, localDate } from '../js/math.js';

const read = f => fs.readFileSync(new URL('../data/' + f, import.meta.url), 'utf8');
const cat = buildCatalog(read('stars.csv'), ...['constellations', 'deepsky', 'places'].map(n => JSON.parse(read(n + '.json'))));
const city = name => cat.places.find(p => p.name === name);
const plan = (name, date, opts) => { const night = nightOf(date, city(name)); return { night, tour: planTour(night, cat, solarSystem(night.obs), opts) }; };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

test('Polaris stands due north at the height of the latitude', () => {
  const polaris = cat.stars.find(s => s.name === 'Polaris'), place = city('Berlin');
  const [az, alt] = toAzAlt(apply(skyMatrix(Date.UTC(2027, 0, 1, 20), observer(place)), polaris.v));
  near(alt, place.lat, 1, 'altitude'); near(((az + 180) % 360) - 180, 0, 1.5, 'azimuth');
});

test('sunset and sunrise in Berlin match published times', () => {
  const n = nightOf('2027-06-21', city('Berlin')); // 21:33 and 04:43 CEST
  near(n.sunset, Date.UTC(2027, 5, 21, 19, 33), 2 * MIN, 'sunset'); near(n.sunrise, Date.UTC(2027, 5, 22, 2, 43), 2 * MIN, 'sunrise');
});

test('Mars and Jupiter oppositions of 2027 fall on the right days', () => {
  near(opposition('Mars', Date.UTC(2027, 1, 1)), Date.UTC(2027, 1, 19, 16), 12 * HOUR, 'Mars');
  near(opposition('Jupiter', Date.UTC(2027, 1, 1)), Date.UTC(2027, 1, 10, 24), 24 * HOUR, 'Jupiter');
  assert.equal(opposition('Mars', Date.UTC(2027, 7, 1)), null);
});

test('midnight sun has no tour; polar night has one', () => {
  const summer = plan('Murmansk', '2027-06-21'), winter = plan('Murmansk', '2026-12-21');
  assert.equal(summer.night.kind, 'sunlit'); assert.equal(summer.tour.length, 0);
  assert.equal(winter.night.kind, 'dark'); assert.ok(winter.tour.length >= 4);
});

test('after midnight, tonight still means the evening before', () => {
  const p = city('Berlin');
  assert.equal(tonightDate(Date.UTC(2027, 0, 2, 0, 30), p), '2027-01-01');
  assert.equal(tonightDate(Date.UTC(2027, 0, 2, 11), p), '2027-01-02');
});

test('local noon is noon across time zones and clock changes', () => {
  for (const [tz, d] of [['Asia/Kolkata', '2027-03-01'], ['America/New_York', '2027-03-14'], ['Pacific/Auckland', '2027-09-26'], ['Pacific/Kiritimati', '2027-01-01']]) {
    const t = localNoon(d, tz);
    assert.equal(localDate(t, tz), d); assert.match(new Date(t).toLocaleTimeString('en-GB', { timeZone: tz }), /^12:00/);
  }
});

test('every hand-written sight points at a real object', () => {
  for (const s of SIGHTS) { const t = sightTarget(s, cat); assert.ok(t?.vec?.().every(Number.isFinite), s.id); assert.ok(s.text({ alt: 40, month: 'May', season: 5 }).length > 80, s.id); }
  const alpha = sightTarget(SIGHTS.find(s => s.id === 'alpha-centauri'), cat);
  near(alpha.mag, 0, .5, 'Alpha Centauri magnitude');
});

test('everywhere, all year: stops are in order, above the horizon and in a dark enough sky', () => {
  for (const name of ['Berlin', 'New York', 'Sydney', 'Singapore', 'Nairobi', 'Reykjavík', 'Ushuaia']) for (let m = 1; m <= 12; m++) {
    const date = `2027-${String(m).padStart(2, '0')}-15`, { night, tour } = plan(name, date), where = `${name} ${date}`;
    if (night.kind === 'sunlit') continue;
    assert.ok(tour.length >= (night.lowest < -9 ? 4 : 0) && tour.length <= 12, `${where}: ${tour.length} stops`);
    assert.equal(new Set(tour.map(s => s.id)).size, tour.length, where);
    let last = 0;
    for (const s of tour) {
      const p = nearest(track(night, s.target), s.at);
      assert.ok(s.at > last, `${where}: ${s.id} out of order`); last = s.at;
      assert.ok(p.alt >= 5, `${where}: ${s.id} at ${p.alt}°`); assert.ok(p.sun < -3, `${where}: ${s.id} with Sun at ${p.sun}°`);
      assert.ok(s.title && s.text && !/undefined|NaN/.test(s.title + s.text + s.gear), `${where}: ${s.id} text`);
    }
  }
});

test('a tour planned mid-night skips what is already past', () => {
  const full = plan('Berlin', '2027-01-01'), from = full.night.darkStart + 5 * HOUR, late = plan('Berlin', '2027-01-01', { from });
  assert.ok(late.tour.length >= 4); assert.ok(late.tour.every(s => s.at >= from - 1));
});

test('rise and set times match the horizon crossing', () => {
  const night = nightOf('2027-01-01', city('Berlin')), tr = track(night, sightTarget(SIGHTS.find(s => s.id === 'sirius'), cat)), e = events(tr);
  near(nearest(tr, e.rise).alt, -.57, .3, 'rise altitude'); near(e.top.az, 180, 4, 'culmination azimuth');
});

test('projecting and unprojecting a direction returns it', () => {
  const v = Object.assign(new View(), { w: 800, h: 600, cx: 450, cy: 280, span: 500, az: 210, alt: 35, fov: 70 }); v.update();
  for (const [az, alt] of [[210, 35], [180, 10], [250, 60], [200, 89]]) { const d = fromAzAlt(az, alt); assert.ok(angle(d, v.unproject(...v.project(d))) < 1e-4); }
  const [x0] = v.project(fromAzAlt(210, 35)), [x1] = v.project(fromAzAlt(220, 35)); assert.ok(x1 > x0, 'turning right moves west when facing south');
});

test('twilight, moonlight and town lights hide faint stars', () => {
  const dark = limitingMagnitude({ sunAlt: -30 });
  assert.ok(limitingMagnitude({ sunAlt: -6 }) < 2); assert.ok(limitingMagnitude({ sunAlt: -30, moonAlt: 50, moonLit: 1 }) < dark - 1); assert.ok(limitingMagnitude({ sunAlt: -30, site: 3.7 }) < 4);
});

test('directions are phrased in fists', () => {
  assert.equal(whereToLook(135, 31), 'Face southeast and look three fists above the horizon.'); assert.equal(whereToLook(10, 80), 'Look almost straight up.');
});
