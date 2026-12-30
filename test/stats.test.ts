import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BackupError, type Data, defaultSettings, fromCsv, fromJson, isRecord, isWeek, mealsCsv, mergeBy, setsCsv, toJson, weeksCsv } from '../core/backup.ts';
import { addDays, daysBetween, isDay, mondayOf, weekdayOf } from '../core/dates.ts';
import { eatenTotals, toggleMeal } from '../core/diet.ts';
import type { DietDay } from '../core/plan.ts';
import type { WorkoutRecord } from '../core/session.ts';
import { sampleHistory } from '../core/sample.ts';
import { bests, daysDone, lastTime, liftSeries, newBests, reachedTop, streak, trainingDays, weekFacts } from '../core/stats.ts';
import { plan } from './helpers.ts';

type S = [kg: number | null, reps: number | null, seconds?: number];
const rec = (date: string, move: string, sets: S[]): WorkoutRecord => {
  const at = Date.parse(`${date}T10:00:00Z`);
  return { id: `r-${date}-${move}`, date, weekday: weekdayOf(date), focus: 'x', startedAt: at, finishedAt: at + 1000, plannedSets: 3, exercises: [{ name: move, target: '10', sets: sets.map(([kg, reps, seconds]) => ({ move, kg, reps, seconds: seconds ?? null, at })) }] };
};

test('dates', () => {
  assert.equal(weekdayOf('2026-01-05'), 0);
  assert.equal(mondayOf('2026-01-11'), '2026-01-05');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(daysBetween('2026-03-01', '2026-04-01'), 31);
  assert.ok(!isDay('2026-02-30'));
});
test('bests: heavier first, then reps; the first try is not a record', () => {
  const a = rec('2026-01-05', 'Press', [[20, 12], [22.5, 8]]);
  const b = rec('2026-01-12', 'Press', [[22.5, 10]]);
  assert.equal(bests([b, a]).get('Press')?.reps, 10);
  assert.deepEqual(newBests(a, [a, b]), []);
  assert.equal(newBests(b, [a, b])[0]?.before.reps, 8);
  assert.equal(bests([rec('2026-01-05', 'Plank', [[null, null, 40], [null, null, 45]])]).get('Plank')?.seconds, 45);
});
test('last time and the top of the range', () => {
  const rs = [rec('2026-01-05', 'Press', [[20, 12]]), rec('2026-01-12', 'Press', [[22.5, 12], [22.5, 12], [22.5, 12]])];
  const last = lastTime(rs, 'Press');
  assert.equal(last?.date, '2026-01-12');
  const target = { raw: '10-12', kind: 'reps', low: 10, high: 12, scope: null } as const;
  assert.ok(reachedTop(last?.sets ?? [], target, 3));
  assert.ok(!reachedTop(last?.sets ?? [], target, 4));
  assert.equal(lastTime(rs, 'Curl'), null);
});
test('the streak passes over Sunday and waits for today', () => {
  const days = trainingDays(plan);
  const rs = ['2026-01-08', '2026-01-09', '2026-01-10', '2026-01-12'].map((d) => rec(d, 'a', [[1, 1]]));
  assert.equal(streak(rs, days, '2026-01-12'), 4);
  assert.equal(streak(rs, days, '2026-01-13'), 4);
  assert.equal(streak(rs, days, '2026-01-14'), 0);
  assert.equal(streak([], days, '2026-01-14'), 0);
});
test('the week shows the plan day that was done, whichever date it was done on', () => {
  const late = { ...rec('2026-01-07', 'a', [[1, 1]]), weekday: 0 };
  assert.deepEqual([...daysDone([late], '2026-01-11')], [0]);
  assert.deepEqual([...daysDone([late], '2026-01-12')], []);
  assert.deepEqual(weekFacts([rec('2026-01-05', 'Hip', [[50, 8]])], '2026-01-08', 'Hip'), { workouts: 1, hipThrust: 50 });
});
test('lift charts use one measure, best set per day', () => {
  assert.deepEqual(liftSeries([rec('2026-01-12', 'P', [[25, 5], [20, 9]]), rec('2026-01-05', 'P', [[null, 12]])], 'P'), { metric: 'kg', points: [{ date: '2026-01-12', value: 25 }] });
});
test('meals add up to the day total', () => {
  const monday = plan.diet.days[0] as DietDay;
  let day = { date: '2026-01-05', diet: 'egg' as const, eaten: [] as string[] };
  for (const m of monday.meals) day = { ...toggleMeal(day, m.name), diet: 'egg' };
  assert.deepEqual(eatenTotals(monday, day, 'egg').eaten, { kcal: 1790, protein: 102 });
  assert.deepEqual(eatenTotals(monday, toggleMeal(day, 'Lunch'), 'egg').eaten, { kcal: 1180, protein: 76 });
  assert.deepEqual(eatenTotals(monday, null, 'veg'), { eaten: { kcal: 0, protein: 0 }, planned: { kcal: 1940, protein: 100 } });
});
test('sample history is valid, repeatable and stays in the past', () => {
  const s = sampleHistory(plan, '2026-01-14');
  assert.ok(s.records.every(isRecord) && s.weeks.every(isWeek));
  assert.ok(s.records.every((r) => r.date < '2026-01-14' && r.id.startsWith('sample-')));
  assert.deepEqual(sampleHistory(plan, '2026-01-14'), s);
});

const data = (): Data => ({ settings: { ...defaultSettings, unit: 'lb' }, ...sampleHistory(plan, '2026-01-14'), meals: [{ date: '2026-01-05', diet: 'veg', eaten: ['Lunch', 'Dinner'] }], customPlan: plan });
test('a JSON backup comes back whole', () => assert.deepEqual(fromJson(toJson(data(), 0)), data()));
test('CSV files come back whole, including awkward text', () => {
  const d = data();
  const week = { ...d.weeks[0], notes: '=1+1, "quoted"\nsecond line' } as Data['weeks'][number];
  assert.deepEqual(fromCsv(setsCsv(d.records)).records, d.records);
  assert.deepEqual(fromCsv(weeksCsv([week])).weeks, [week]);
  assert.match(weeksCsv([week]), /"'=1\+1/);
  assert.deepEqual(fromCsv(mealsCsv(d.meals)).meals, d.meals);
});
test('damaged backups are refused whole', () => {
  assert.throws(() => fromJson('{'), BackupError);
  assert.throws(() => fromJson('{"app":"other"}'), /not a Sixday backup/);
  assert.throws(() => fromJson(toJson(data(), 0).replace('"version": 1', '"version": 2')), /newer version/);
  assert.throws(() => fromJson(toJson(data(), 0).replace(/"date": "[^"]+"/, '"date": "soon"')), /damaged/);
  assert.throws(() => fromCsv(weeksCsv(data().weeks).replace(/,6\d\.?\d*,/, ',heavy,')), /Line 2/);
  assert.throws(() => fromCsv('a,b\n1,2'), /headings/);
});
test('merging replaces the same key and keeps the rest', () => {
  assert.deepEqual(mergeBy([{ k: 1, v: 'a' }, { k: 2, v: 'b' }], [{ k: 2, v: 'c' }], (x) => x.k), [{ k: 1, v: 'a' }, { k: 2, v: 'c' }]);
});
