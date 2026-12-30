// Invented history for a first-time visitor, so the charts have something to show. It is worked
// out on demand and never written to storage, so it cannot mix with real entries.
import { addDays, mondayOf } from './dates.ts';
import type { Plan } from './plan.ts';
import type { WorkoutRecord } from './session.ts';
import type { WeekEntry } from './stats.ts';

const WEEKS = 10;
const START: [RegExp, number][] = [[/hip thrust/i, 40], [/leg press/i, 60], [/deadlift/i, 30], [/pulldown|row/i, 25], [/curl|extension|abduction|adduction|pull through|calf|pushdown/i, 17.5], [/goblet|swing/i, 12], [/press|thruster/i, 8], [/raise|kickback|face pull/i, 5]];

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleHistory(plan: Plan, today: string): { records: WorkoutRecord[]; weeks: WeekEntry[] } {
  const rnd = random(6);
  const first = addDays(mondayOf(today), -7 * (WEEKS - 1));
  const records: WorkoutRecord[] = [];
  const weeks: WeekEntry[] = [];
  for (let w = 0; w < WEEKS; w++) {
    let workouts = 0;
    let hip: number | null = null;
    for (const day of plan.days) {
      const date = addDays(first, w * 7 + day.weekday);
      if (!day.exercises.length || date >= today || (w < WEEKS - 2 && rnd() < 0.14)) continue;
      workouts++;
      const startedAt = new Date(`${date}T18:30:00`).getTime() + Math.floor(rnd() * 20) * 60_000;
      let at = startedAt + 8 * 60_000;
      const exercises = day.exercises.map((e) => {
        const base = START.find(([p]) => p.test(e.moves.main.name))?.[1] ?? null;
        const kg = e.target.kind === 'time' || base === null ? null : base + Math.floor((w + (base % 2)) / 2) * (base >= 25 ? 2.5 : base >= 10 ? 1 : 0.5);
        if (/hip thrust/i.test(e.moves.main.name)) hip = kg;
        return {
          name: e.moves.main.name, target: e.target.raw,
          sets: Array.from({ length: e.sets }, () => {
            at += ((e.rest.seconds ?? 0) + 45) * 1000;
            const amount = Math.round(e.target.low + (e.target.high - e.target.low) * Math.min(1, rnd() * 0.6 + w / WEEKS / 2));
            return { move: e.moves.main.name, kg, reps: e.target.kind === 'reps' ? amount : null, seconds: e.target.kind === 'time' ? amount : null, at };
          }),
        };
      });
      records.push({ id: `sample-${date}`, date, weekday: day.weekday, focus: day.focus, startedAt, finishedAt: at + 10 * 60_000, plannedSets: exercises.reduce((n, e) => n + e.sets.length, 0), exercises });
    }
    if (w === WEEKS - 1) continue;
    const wobble = (n: number): number => Math.round((rnd() - 0.5) * n * 10) / 10;
    weeks.push({
      week: w + 1, date: addDays(first, w * 7 + 6), weight: Math.round((65 - w * 0.2 + wobble(0.6)) * 10) / 10, waist: Math.round((78 - w * 0.3 + wobble(0.8)) * 2) / 2,
      hips: Math.round((99 - w * 0.12 + wobble(0.8)) * 2) / 2, workouts, hipThrust: hip, sleep: Math.round((7 + wobble(1.4)) * 2) / 2, notes: w === 4 ? 'Lighter week' : '',
    });
  }
  return { records, weeks };
}
