import test from 'node:test';
import assert from 'node:assert/strict';
import { frameAt, place, fade } from '../js/photos.js';
import { fromRaDec } from '../js/math.js';

test('photographs sit north up, east left, at true scale', () => {
  const f = frameAt(83.82, -5.39), at = (ra, dec) => place(f, 1.5, fromRaDec(ra, dec)), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);
  near(at(83.82, -5.39)[0], .5); near(at(83.82, -5.39)[1], .5);
  near(at(83.82, -4.64)[1], 0);                                        // half a width north is the top edge
  near(at(83.82 + .75 / Math.cos(5.39 * Math.PI / 180), -5.39)[0], 0); // half a width east is the left edge
  assert.equal(at(263.82, 5.39), null);
});
test('photographs stay hidden in wide views and are solid up close', () => { assert.equal(fade(60, 1.5), 0); assert.equal(fade(1.5, 1.5), 1); assert.ok(fade(9, 1.5) > 0 && fade(9, 1.5) < 1); });
