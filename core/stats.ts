import { addDays, mondayOf, weekdayOf } from './dates.ts';
import type { RecordSet, WorkoutRecord } from './session.ts';
import type { Plan, Target } from './plan.ts';
import type { SheetWeek } from './importer.ts';

export type WeekEntry = SheetWeek & { date: string };
export interface Best extends RecordSet { date: string }

const byTime = (a: WorkoutRecord, b: WorkoutRecord): number => a.startedAt - b.startedAt;
export const oldestFirst = (r: WorkoutRecord[]): WorkoutRecord[] => [...r].sort(byTime);

/** Heavier wins; at the same weight, longer wins, then more reps. */
export function compareSets(a: RecordSet, b: RecordSet): number {
  return (a.kg ?? 0) - (b.kg ?? 0) || (a.seconds ?? 0) - (b.seconds ?? 0) || (a.reps ?? 0) - (b.reps ?? 0);
}

export function bests(records: WorkoutRecord[]): Map<string, Best> {
  const out = new Map<string, Best>();
  for (const r of oldestFirst(records)) for (const e of r.exercises) for (const s of e.sets) {
    const old = out.get(s.move);
    if (!old || compareSets(s, old) > 0) out.set(s.move, { ...s, date: r.date });
  }
  return out;
}

/** Bests beaten in this workout. A first attempt is a starting point, not a record. */
export function newBests(record: WorkoutRecord, others: WorkoutRecord[]): { now: Best; before: Best }[] {
  const earlier = bests(others.filter((r) => r.id !== record.id && r.startedAt < record.startedAt));
  return [...bests([record]).values()].flatMap((now) => {
    const before = earlier.get(now.move);
    return before && compareSets(now, before) > 0 ? [{ now, before }] : [];
  });
}

export function lastTime(records: WorkoutRecord[], move: string): { date: string; sets: RecordSet[] } | null {
  for (const r of oldestFirst(records).reverse()) {
    const sets = r.exercises.flatMap((e) => e.sets.filter((s) => s.move === move));
    if (sets.length) return { date: r.date, sets };
  }
  return null;
}

/** The sheet says to add weight once every set reaches the top of its range. */
export function reachedTop(sets: RecordSet[], target: Target, planned: number): boolean {
  return target.kind === 'reps' && sets.length >= planned && sets.every((s) => (s.kg ?? 0) > 0 && (s.reps ?? 0) >= target.high);
}

export const trainingDays = (plan: Plan): Set<number> => new Set(plan.days.filter((d) => d.exercises.length).map((d) => d.weekday));

/** Training days in a row with a workout. Rest days are passed over, and today only counts once it is done. */
export function streak(records: WorkoutRecord[], training: Set<number>, today: string): number {
  const done = new Set(records.map((r) => r.date));
  if (!training.size) return 0;
  let n = 0;
  for (let day = today; ; day = addDays(day, -1)) {
    if (!training.has(weekdayOf(day))) continue;
    if (done.has(day)) n++;
    else if (day !== today) return n;
  }
}

/** Which of the plan's days were done in the week holding this date. */
export function daysDone(records: WorkoutRecord[], date: string): Set<number> {
  const from = mondayOf(date);
  const to = addDays(from, 6);
  return new Set(records.filter((r) => r.date >= from && r.date <= to).map((r) => r.weekday));
}

export type Metric = 'kg' | 'reps' | 'seconds';
export interface Point { date: string; value: number }
export interface LiftSeries { metric: Metric; points: Point[] }

/** The best set of each day. Weight is charted when the move was ever loaded, otherwise time or reps. */
export function liftSeries(records: WorkoutRecord[], move: string): LiftSeries {
  const sets = oldestFirst(records).flatMap((r) => r.exercises.flatMap((e) => e.sets.filter((s) => s.move === move).map((s) => ({ ...s, date: r.date }))));
  const metric: Metric = sets.some((s) => (s.kg ?? 0) > 0) ? 'kg' : sets.some((s) => (s.seconds ?? 0) > 0) ? 'seconds' : 'reps';
  const best = new Map<string, number>();
  for (const s of sets) {
    const v = s[metric];
    if (v) best.set(s.date, Math.max(v, best.get(s.date) ?? 0));
  }
  return { metric, points: [...best].map(([date, value]) => ({ date, value })) };
}

export function weekSeries(weeks: WeekEntry[], key: 'weight' | 'waist' | 'hips' | 'hipThrust'): Point[] {
  return [...weeks].sort((a, b) => a.date.localeCompare(b.date)).flatMap((w) => (w[key] === null ? [] : [{ date: w.date, value: w[key] }]));
}

/** What the workout log already knows about a week, offered when filling it in. */
export function weekFacts(records: WorkoutRecord[], date: string, hipThrust: string | null): { workouts: number; hipThrust: number | null } {
  const from = mondayOf(date);
  const inWeek = records.filter((r) => r.date >= from && r.date <= addDays(from, 6));
  const best = hipThrust ? bests(inWeek).get(hipThrust)?.kg ?? null : null;
  return { workouts: daysDone(records, date).size, hipThrust: best };
}
