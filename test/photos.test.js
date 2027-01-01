import test from 'node:test';
import assert from 'node:assert/strict';
import { frameAt, place, fade, Photos } from '../js/photos.js';
import { fromRaDec } from '../js/math.js';

test('photographs sit north up, east left, at true scale', () => {
  const f = frameAt(83.82, -5.39), at = (ra, dec) => place(f, 1.5, fromRaDec(ra, dec)), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);
  near(at(83.82, -5.39)[0], .5); near(at(83.82, -5.39)[1], .5);
  near(at(83.82, -4.64)[1], 0);                                        // half a width north is the top edge
  near(at(83.82 + .75 / Math.cos(5.39 * Math.PI / 180), -5.39)[0], 0); // half a width east is the left edge
  assert.equal(at(263.82, 5.39), null);
});
test('photographs stay hidden in wide views and are solid up close', () => { assert.equal(fade(60, 1.5), 0); assert.equal(fade(1.5, 1.5), 1); assert.ok(fade(9, 1.5) > 0 && fade(9, 1.5) < 1); });
import { View } from '../js/view.js';
import { planetDisc } from '../js/ephemeris.js';
import { dot, cross } from '../js/math.js';
test('the camera projection round-trips and keeps straight-line scale', () => {
  const v = Object.assign(new View(), { w: 1600, h: 900, cx: 800, cy: 450, span: 900, az: 270, alt: 20, fov: 70, flat: true }); v.update();
  for (const [x, y] of [[100, 80], [1500, 700]]) { const p = v.project(v.unproject(x, y)); assert.ok(Math.hypot(p[0] - x, p[1] - y) < 1e-6); }
});
test('planets have sensible sizes and right-handed axes', () => {
  const ms = Date.UTC(2027, 1, 10); // Jupiter at opposition
  const j = planetDisc('Jupiter', ms); assert.ok(Math.abs(j.radius * 7200 - 45.5) < 1.5, `${j.radius * 7200} arcseconds`);
  cross(j.N, j.X).forEach((c, i) => assert.ok(Math.abs(c - j.Y[i]) < 1e-9)); assert.ok(Math.abs(dot(j.N, j.X)) < 1e-9);
});
test('bright stars keep the easily burnt-out survey away', () => {
  const p = new Photos([], 'http://x/'); p.glare = [{ v: [1, 0, 0], mag: 2 }];
  assert.ok(p.dazzled([1, 0, 0], .1)); assert.ok(!p.dazzled([Math.cos(.01), Math.sin(.01), 0], .1));
});
