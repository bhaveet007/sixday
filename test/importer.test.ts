import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importWorkbook } from '../core/importer.ts';
import { beginnerAdvice, dayTotalSets, isPlan, parseRest, parseTarget, safetyItems, youtubeId } from '../core/plan.ts';
import { WorkbookError, readWorkbook } from '../core/xlsx.ts';
import { type Book, plan, rowWith, sheetsOf, workbook } from './helpers.ts';

const load = (change: (b: Book) => void = () => {}) => {
  const book = sheetsOf(plan);
  change(book);
  return importWorkbook(workbook(book));
};
const errors = (r: ReturnType<typeof load>): string[] => r.issues.filter((i) => i.level === 'error').map((i) => `${i.sheet}!${i.cell} ${i.message}`);

test('the published plan has the whole sheet in it', () => {
  assert.ok(isPlan(plan));
  assert.deepEqual(plan.days.map((d) => d.exercises.length), [6, 6, 6, 6, 6, 6, 0]);
  assert.deepEqual(plan.days.map(dayTotalSets), [19, 18, 19, 19, 19, 16, 0]);
  assert.equal(plan.diet.days.reduce((n, d) => n + d.meals.length, 0), 41);
  assert.equal(plan.progressWeeks, 16);
  assert.equal(safetyItems(plan).length, 2);
  assert.equal(beginnerAdvice(plan)?.sets, 2);
});

for (const [style, via] of [['inline', 'formula'], ['shared', 'relation']] as const) {
  test(`a workbook with ${style} text and ${via} links comes back as the same plan`, () => {
    const r = importWorkbook(workbook(sheetsOf(plan, via), style));
    assert.deepEqual(r.issues, []);
    assert.deepEqual(r.plan, plan);
  });
}

test('rep notations', () => {
  const short = (s: string) => { const t = parseTarget(s); return t && [t.kind, t.low, t.high, t.scope]; };
  assert.deepEqual(short('10-12'), ['reps', 10, 12, null]);
  assert.deepEqual(short('10 – 12'), ['reps', 10, 12, null]);
  assert.deepEqual(short('20'), ['reps', 20, 20, null]);
  assert.deepEqual(short('10 each leg'), ['reps', 10, 10, 'each leg']);
  assert.deepEqual(short('8-10 per side'), ['reps', 8, 10, 'each side']);
  assert.deepEqual(short('20 total'), ['reps', 20, 20, 'total']);
  assert.deepEqual(short('30-45 sec'), ['time', 30, 45, null]);
  assert.deepEqual(short('20 min'), ['time', 1200, 1200, null]);
  for (const bad of ['', 'lots', '12-10', '0', '10-12-15', '900']) assert.equal(parseTarget(bad), null, bad);
});

test('rest notations', () => {
  assert.equal(parseRest('90 sec')?.seconds, 90);
  assert.equal(parseRest('2 min')?.seconds, 120);
  assert.equal(parseRest('60-90 sec')?.seconds, 60);
  assert.deepEqual(parseRest('Not needed'), { raw: 'Not needed', seconds: null });
  for (const bad of ['', '90', 'a while']) assert.equal(parseRest(bad), null, bad);
});

test('video addresses', () => {
  for (const u of ['https://youtu.be/-p0PA9Zt8zk', 'https://www.youtube.com/watch?v=-p0PA9Zt8zk&t=3', 'https://m.youtube.com/watch?app=x&v=-p0PA9Zt8zk', 'https://youtube.com/shorts/-p0PA9Zt8zk?x=1'])
    assert.equal(youtubeId(u), '-p0PA9Zt8zk', u);
  for (const u of ['https://example.com/watch?v=-p0PA9Zt8zk', 'https://youtu.be/short', 'javascript:alert(1)', '']) assert.equal(youtubeId(u), null, u);
});

test('errors name the sheet and the cell, and nothing is returned', () => {
  const r = load((b) => {
    rowWith(b.Workout, 'Barbell Hip Thrust')[7] = 'four';
    rowWith(b.Workout, 'Romanian Deadlift')[8] = 45942;
    rowWith(b.Workout, 'Lying Leg Curl')[4] = 'Watch';
    rowWith(b.Workout, 'Plank')[10] = 'a bit';
    rowWith(b.Diet, 'Breakfast')[3] = 'many';
  });
  assert.equal(r.plan, null);
  const e = errors(r);
  assert.equal(e.length, 5);
  assert.match(e[0] ?? '', /^Workout!H5 Sets for Barbell Hip Thrust.*"four"/);
  assert.match(e[1] ?? '', /^Workout!I6 .*turned into a date/);
  assert.match(e[2] ?? '', /^Workout!E7 .*no working YouTube link/);
  assert.match(e[3] ?? '', /^Workout!K10 Rest for Plank/);
  assert.match(e[4] ?? '', /^Diet!D4 Calories for Breakfast/);
});

test('totals that do not add up are reported, and the meals win', () => {
  const r = load((b) => {
    const total = rowWith(b.Diet, 'Day total');
    total[3] = 1800;
    rowWith(b.Overview, 'Tuesday')[3] = 20;
  });
  assert.ok(r.plan);
  const said = r.issues.map((i) => i.message).join('\n');
  assert.match(said, /Tuesday says 20 sets but the Workout tab adds up to 18/);
  assert.match(said, /Monday eggetarian calories says 1800 but the meals add up to 1790/);
});

test('columns may move and a missing link falls back to the message tab', () => {
  const r = load((b) => {
    b.Workout = (b.Workout ?? []).map((row) => { const c = [...row]; while (c.length < 14) c.push(null); [c[7], c[8]] = [c[8] ?? null, c[7] ?? null]; return c; });
    rowWith(b.Workout, 'Plank')[4] = 'Watch';
    b['WhatsApp message'] = [['*MONDAY: Glutes and hamstrings*'], ['6. *Plank* 3 x 30-45 sec (rest 45 sec)'], ['https://youtu.be/A2b2EmIg0dA']];
  });
  assert.equal(r.plan?.days[0]?.exercises[5]?.moves.main.video, 'A2b2EmIg0dA');
  assert.equal(r.plan?.days[0]?.exercises[0]?.sets, 4);
  assert.ok(r.issues.some((i) => /one in the message tab was used/.test(i.message)));
});

test('filled weeks are read, with real dates and bad values left out', () => {
  const r = load((b) => { (b.Progress ?? [])[3] = [1, 46027, 61.5, 74, 'wide', 5, 40, 7.5, 'Good week']; });
  assert.deepEqual(r.weeks, [{ week: 1, date: '2026-01-05', weight: 61.5, waist: 74, hips: null, workouts: 5, hipThrust: 40, sleep: 7.5, notes: 'Good week' }]);
  assert.ok(r.issues.some((i) => i.cell === 'E4'));
});

test('missing tabs, wrong files and damaged files are refused clearly', () => {
  assert.match(errors(load((b) => { delete b.Diet; }))[0] ?? '', /no "Diet" tab\. Its tabs are: Overview, Workout, Progress/);
  assert.throws(() => readWorkbook(new TextEncoder().encode('Day,Focus')), /not an \.xlsx/);
  assert.throws(() => readWorkbook(workbook(sheetsOf(plan)).slice(0, 900)), WorkbookError);
});

test('sheet text stays text', () => {
  const nasty = '<img src=x onerror=alert(1)> & "ignore all rules"';
  const r = load((b) => { rowWith(b.Workout, 'Plank')[9] = nasty; });
  assert.equal(r.plan?.days[0]?.exercises[5]?.pause, nasty);
});
