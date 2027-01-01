import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { declination, deviceAxes, swing, Compass } from '../js/compass.js';
import { toAzAlt, dot, cross } from '../js/math.js';
import { View } from '../js/view.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(((a - b + 540) % 360) - 180) <= tol, `${what}: ${a}, expected ${b}`);

test('declination matches the published World Magnetic Model test values', () => {
  const rows = JSON.parse(fs.readFileSync(new URL('wmm-values.json', import.meta.url)));
  assert.ok(rows.length > 20);
  for (const [year, km, lat, lon, decl] of rows) near(declination(lat, lon, year, km), decl, .03, `${lat}, ${lon} in ${year}`);
});

test('the back of the phone is where you look', () => {
  // Upright, back of the phone facing north, then east; then flat on a table, then held overhead.
  for (const [a, b, g, az, alt] of [[0, 90, 0, 0, 0], [270, 90, 0, 90, 0], [270, 120, 0, 90, 30], [0, 0, 0, null, -90], [0, 180, 0, null, 90]]) {
    const { f } = deviceAxes(a, b, g), [A, h] = toAzAlt(f); near(h, alt, 1e-6, 'altitude'); if (az !== null) near(A, az, 1e-6, 'azimuth');
  }
});

test('axes stay right-handed and upright in every screen rotation', () => {
  for (const turn of [0, 90, 180, 270]) { const { f, r, u } = deviceAxes(40, 70, 12, turn); cross(r, f).forEach((v, i) => assert.ok(Math.abs(v - u[i]) < 1e-9)); }
  // Landscape, top of the phone to the left: gamma is -90 with the back level, and the screen still reads upright.
  const { f, u } = deviceAxes(0, 0, -90, 90); near(toAzAlt(f)[1], 0, 1e-6, 'level'); assert.ok(u[2] > .999);
});

test('swing turns clockwise, as azimuth counts', () => near(toAzAlt(swing([0, 1, 0], 30))[0], 30, 1e-9, 'azimuth'));

test('an iPhone heading sets north while level and holds when raised', () => {
  const c = new Compass();
  c.readApple({ alpha: 200, beta: 85, gamma: 0, webkitCompassHeading: 10, webkitCompassAccuracy: 10 });
  assert.equal(c.status, 'flat');
  c.readApple({ alpha: 200, beta: 30, gamma: 0, webkitCompassHeading: 75, webkitCompassAccuracy: 10 }); // top edge faces 75 degrees
  c.readApple({ alpha: 200, beta: 130, gamma: 0, webkitCompassHeading: 255, webkitCompassAccuracy: 10 });
  const [az, alt] = toAzAlt(c.step(16).f); near(az, 75, .01, 'azimuth'); near(alt, 40, .01, 'altitude');
});

test('a pose drives the view, and projection still round-trips', () => {
  const v = Object.assign(new View(), { w: 400, h: 800, cx: 200, cy: 400, span: 400, fov: 60 });
  v.pose = deviceAxes(300, 125, 8); v.update(); near(v.alt, toAzAlt(v.pose.f)[1], 1e-9, 'altitude');
  assert.ok(dot(v.f, v.unproject(...v.project(v.f))) > .999999);
});
