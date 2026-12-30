import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, duration, elapsedMs, emptyWatch, extendCountdown, isOver, pauseWatch, remainingMs, runWatch, spoken, startCountdown } from '../core/timer.ts';
import { fromKg, stepWeight, toKg } from '../core/units.ts';

test('a countdown is right after any gap, with no ticks in between', () => {
  const c = startCountdown(90, 1000);
  assert.equal(remainingMs(c, 1000), 90_000);
  assert.equal(remainingMs(c, 61_000), 30_000);
  assert.equal(remainingMs(c, 9_999_999), 0);
  assert.ok(!isOver(c, 90_999));
  assert.ok(isOver(c, 91_000));
  assert.equal(remainingMs(c, -500_000), 90_000, 'a clock moved back cannot lengthen the rest');
});
test('extending after it ran out counts from now', () => {
  assert.equal(extendCountdown(startCountdown(60, 0), 15, 100_000).endsAt, 115_000);
  assert.equal(extendCountdown(startCountdown(60, 0), 15, 30_000).endsAt, 75_000);
});
test('a stopwatch adds up its runs', () => {
  let w = runWatch(emptyWatch, 0);
  assert.equal(runWatch(w, 5000), w);
  w = pauseWatch(w, 10_000);
  assert.equal(elapsedMs(w, 99_000), 10_000);
  assert.equal(elapsedMs(runWatch(w, 100_000), 105_000), 15_000);
});
test('times read naturally', () => {
  assert.equal(clock(90_000), '1:30');
  assert.equal(clock(59_100, 'up'), '1:00');
  assert.equal(clock(100, 'up'), '0:01');
  assert.equal(clock(3_725_000), '1:02:05');
  assert.equal(duration(75 * 60_000), '1 h 15 min');
  assert.deepEqual([45, 75, 90, 120, 1200].map(spoken), ['45 sec', '75 sec', '1 min 30 sec', '2 min', '20 min']);
});
test('switching units never drifts a weight', () => {
  for (let lb = 0.5; lb < 500; lb += 0.5) assert.equal(fromKg(toKg(lb, 'lb'), 'lb'), lb);
  assert.equal(fromKg(20, 'lb'), 44.1);
  assert.deepEqual([stepWeight(null, 1, 'kg'), stepWeight(21, 1, 'kg'), stepWeight(21, -1, 'kg'), stepWeight(2.5, -1, 'kg'), stepWeight(null, -1, 'kg'), stepWeight(45, 1, 'lb')], [2.5, 22.5, 20, null, null, 50]);
});
