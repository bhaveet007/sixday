import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Session, type SessionEvent, currentItem, doneSets, isSession, startSession, step, toRecord } from '../core/session.ts';
import type { DayPlan } from '../core/plan.ts';
import { plan } from './helpers.ts';

const T = Date.UTC(2026, 0, 5, 12);
const day = (n: number): DayPlan => plan.days[n] as DayPlan;
const run = (s: Session, ...events: SessionEvent[]): Session => events.reduce(step, s);
const reps = (n: number, kg: number | null = null, now = T): SessionEvent => ({ type: 'log', values: { kg, reps: n, seconds: null }, now });
const begin = (n = 0): Session => run(startSession(day(n), { id: 'a', now: T }), { type: 'begin' });

test('logging a set starts the rest from the sheet, and the clock ends it', () => {
  let s = run(begin(), reps(12, 40));
  assert.equal(s.phase, 'rest');
  assert.deepEqual(s.rest, { endsAt: T + 90_000, total: 90 });
  assert.equal(step(s, { type: 'tick', now: T + 89_999 }), s);
  s = step(s, { type: 'tick', now: T + 3_600_000 });
  assert.equal(s.phase, 'work');
  assert.equal(s.restEndedAt, T + 90_000);
});

test('rest can be extended or skipped', () => {
  const s = run(begin(), reps(12), { type: 'addRest', seconds: 15, now: T });
  assert.equal(s.rest?.endsAt, T + 105_000);
  assert.equal(step(s, { type: 'skipRest' }).phase, 'work');
});

test('the last set leads to the next exercise without a rest timer', () => {
  let s = begin();
  for (let i = 0; i < 4; i++) s = run(s, reps(10), { type: 'skipRest' });
  assert.equal(s.phase, 'between');
  assert.equal(step(s, reps(10)), s, 'no fifth set by accident');
  s = step(s, { type: 'next' });
  assert.equal(s.index, 1);
  assert.equal(s.phase, 'work');
});

test('"Not needed" gives no rest even when sets are added', () => {
  let s = step(begin(5), { type: 'goTo', index: 5 });
  assert.equal(currentItem(s).exercise.rest.seconds, null);
  assert.equal(currentItem(s).measure, 'time');
  s = run(s, { type: 'log', values: { kg: null, reps: null, seconds: 1200 }, now: T }, { type: 'extraSet' });
  assert.equal(s.phase, 'work');
  s = { ...s, items: s.items.map((i) => ({ ...i, sets: 3 })) };
  assert.equal(run(s, { type: 'log', values: { kg: null, reps: null, seconds: 60 }, now: T }).phase, 'work');
});

test('swapping keeps earlier sets under the exercise they were done with', () => {
  let s = run(begin(), reps(10, 40), { type: 'skipRest' }, { type: 'swap', variation: 'easier' }, reps(12));
  s = step(s, { type: 'finish', now: T + 1000 });
  assert.deepEqual(toRecord(s).exercises[0]?.sets.map((x) => x.move), ['Barbell Hip Thrust', 'Glute Bridge']);
});

test('a held exercise survives pauses and reloads', () => {
  let s = run(begin(), { type: 'goTo', index: 5 }, { type: 'holdStart', now: T }, { type: 'holdPause', now: T + 20_000 });
  s = JSON.parse(JSON.stringify(s)) as Session;
  assert.ok(isSession(s));
  s = run(s, { type: 'holdStart', now: T + 60_000 }, { type: 'holdPause', now: T + 75_000 });
  assert.equal(s.hold.banked, 35_000);
});

test('skipped exercises are passed over and can be returned to', () => {
  let s = run(begin(), { type: 'skipExercise' }, { type: 'skipExercise' });
  assert.equal(s.index, 2);
  s = step(s, { type: 'goTo', index: 5 });
  for (let i = 0; i < 3; i++) s = run(s, reps(30), { type: 'skipRest' });
  s = step(s, { type: 'next' });
  assert.equal(s.index, 2, 'goes back to the first one left undone, not to a skipped one');
  assert.equal(step(s, { type: 'goTo', index: 0 }).items[0]?.skipped, false);
});

test('sets can be corrected and removed; removing the last one reopens the exercise', () => {
  let s = begin();
  for (let i = 0; i < 4; i++) s = run(s, reps(10, 40), { type: 'skipRest' });
  s = step(s, { type: 'edit', item: 0, set: 1, values: { kg: 42.5, reps: 9, seconds: null } });
  assert.equal(s.items[0]?.logs[1]?.kg, 42.5);
  s = step(s, { type: 'remove', item: 0, set: 3 });
  assert.equal(s.phase, 'work');
  assert.equal(doneSets(s), 3);
});

test('impossible values and events are ignored', () => {
  const s = begin();
  for (const values of [{ kg: null, reps: 0, seconds: null }, { kg: -1, reps: 10, seconds: null }, { kg: NaN, reps: 10, seconds: null }, { kg: null, reps: null, seconds: null }])
    assert.equal(step(s, { type: 'log', values, now: T }), s);
  assert.equal(step(s, { type: 'goTo', index: 99 }), s);
  const done = step(s, { type: 'finish', now: T });
  assert.equal(step(done, reps(10)), done);
  assert.throws(() => startSession(day(6), { id: 'x', now: T }));
});

test('beginner start: easier exercises and no more sets than the sheet advises', () => {
  const s = startSession(day(5), { id: 'a', now: T, beginnerSets: 2 });
  assert.deepEqual(s.items.map((i) => i.sets), [2, 2, 2, 2, 2, 1]);
  assert.ok(s.items.every((i) => i.variation === 'easier'));
});

test('random event storms never break the rules', () => {
  let seed = 7;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 300; round++) {
    let now = T;
    let s = startSession(day(rnd(6)), { id: 'a', now });
    for (let i = 0; i < 80; i++) {
      now += rnd(100_000);
      const events: SessionEvent[] = [{ type: 'begin' }, reps(rnd(20), rnd(60), now), reps(10, null, now), { type: 'log', values: { kg: null, reps: null, seconds: rnd(90) }, now }, { type: 'tick', now }, { type: 'addRest', seconds: 15, now },
        { type: 'skipRest' }, { type: 'next' }, { type: 'extraSet' }, { type: 'skipExercise' }, { type: 'goTo', index: rnd(8) }, { type: 'swap', variation: (['main', 'easier', 'harder'] as const)[rnd(3)] ?? 'main' },
        { type: 'remove', item: rnd(6), set: rnd(4) }, { type: 'holdStart', now }, { type: 'holdPause', now }, { type: 'measure', measure: rnd(2) ? 'reps' : 'time' }];
      const before = s;
      s = step(s, events[rnd(events.length)] as SessionEvent);
      assert.ok(isSession(s));
      assert.equal(s.phase === 'rest', s.rest !== null);
      assert.ok(s.phase !== 'work' || currentItem(s).logs.length < currentItem(s).sets, 'work always has a set left to do');
      assert.ok(doneSets(s) >= doneSets(before) - 1);
    }
  }
});
