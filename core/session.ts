// The guided workout as a state machine: (session, event) -> session. Nothing here reads the clock
// or the screen; every event that needs a time carries it.
import { type DayPlan, type Exercise, type Variation, type Weekday, isExercise } from './plan.ts';
import {
  type Countdown, type Stopwatch, emptyWatch, extendCountdown, isOver, pauseWatch, runWatch, startCountdown,
} from './timer.ts';
import { localDay } from './dates.ts';

export type Measure = 'reps' | 'time';
export interface SetValues { kg: number | null; reps: number | null; seconds: number | null }
export interface SetLog extends SetValues { variation: Variation; at: number }
export interface SessionItem {
  /** A copy of the sheet's row, so changing the plan cannot disturb a workout in progress. */
  exercise: Exercise;
  variation: Variation;
  measure: Measure;
  sets: number;
  logs: SetLog[];
  skipped: boolean;
}
export type Phase = 'warmup' | 'work' | 'rest' | 'between' | 'cooldown' | 'done';
export interface Session {
  id: string;
  date: string;
  weekday: Weekday;
  focus: string;
  startedAt: number;
  finishedAt: number | null;
  phase: Phase;
  index: number;
  items: SessionItem[];
  rest: Countdown | null;
  /** When the last rest ran out, to show how long ago that was. */
  restEndedAt: number | null;
  hold: Stopwatch;
}

export type SessionEvent =
  | { type: 'begin' }
  | { type: 'log'; values: SetValues; now: number }
  | { type: 'tick'; now: number }
  | { type: 'addRest'; seconds: number; now: number }
  | { type: 'skipRest' }
  | { type: 'holdStart'; now: number }
  | { type: 'holdPause'; now: number }
  | { type: 'holdReset' }
  | { type: 'swap'; variation: Variation }
  | { type: 'measure'; measure: Measure }
  | { type: 'edit'; item: number; set: number; values: SetValues }
  | { type: 'remove'; item: number; set: number }
  | { type: 'extraSet' }
  | { type: 'goTo'; index: number }
  | { type: 'skipExercise' }
  | { type: 'next' }
  | { type: 'coolDown' }
  | { type: 'finish'; now: number };

export interface StartOptions { id: string; now: number; beginnerSets?: number | null }

export function startSession(day: DayPlan, o: StartOptions): Session {
  if (!day.exercises.length) throw new Error('A rest day has no workout to start.');
  return {
    id: o.id, date: localDay(o.now), weekday: day.weekday, focus: day.focus, startedAt: o.now, finishedAt: null,
    phase: 'warmup', index: 0, rest: null, restEndedAt: null, hold: emptyWatch,
    items: day.exercises.map((exercise) => ({
      exercise, variation: o.beginnerSets ? 'easier' : 'main', measure: exercise.target.kind,
      sets: o.beginnerSets ? Math.min(o.beginnerSets, exercise.sets) : exercise.sets, logs: [], skipped: false,
    })),
  };
}

export const isComplete = (i: SessionItem): boolean => i.logs.length >= i.sets;
export const currentItem = (s: Session): SessionItem => s.items[s.index] as SessionItem;
export const doneSets = (s: Session): number => s.items.reduce((n, i) => n + i.logs.length, 0);
export const plannedSets = (s: Session): number => s.items.reduce((n, i) => n + i.sets, 0);

/** The next exercise still to do, looking forward first and then back to any left behind. */
export function nextIndex(s: Session): number | null {
  const open = (n: number): boolean => { const i = s.items[n]; return !!i && !isComplete(i) && !i.skipped; };
  for (let n = s.index + 1; n < s.items.length; n++) if (open(n)) return n;
  for (let n = 0; n < s.index; n++) if (open(n)) return n;
  return null;
}

const valid = (v: SetValues): boolean => {
  const ok = (n: number | null, max: number): boolean => n === null || (Number.isFinite(n) && n >= 0 && n <= max);
  return ok(v.kg, 1000) && ok(v.reps, 1000) && ok(v.seconds, 36_000) && ((v.reps ?? 0) > 0 || (v.seconds ?? 0) > 0);
};
const idle = { rest: null, restEndedAt: null, hold: emptyWatch } as const;
const patch = (s: Session, index: number, change: Partial<SessionItem>): SessionItem[] =>
  s.items.map((i, n) => (n === index ? { ...i, ...change } : i));
const moveOn = (s: Session): Session => {
  const n = nextIndex(s);
  return n === null ? { ...s, ...idle, phase: 'cooldown' } : { ...s, ...idle, phase: 'work', index: n };
};

/** Events that make no sense in the current phase return the same object, untouched. */
export function step(s: Session, e: SessionEvent): Session {
  if (s.phase === 'done') return s;
  const item = currentItem(s);
  switch (e.type) {
    case 'begin':
      return s.phase === 'warmup' ? { ...s, phase: 'work' } : s;
    case 'log': {
      if (s.phase !== 'work' || isComplete(item) || !valid(e.values)) return s;
      const logs = [...item.logs, { kg: e.values.kg, reps: e.values.reps, seconds: e.values.seconds, variation: item.variation, at: e.now }];
      const next: Session = { ...s, ...idle, items: patch(s, s.index, { logs, skipped: false }) };
      if (logs.length >= item.sets) return { ...next, phase: 'between' };
      const secs = item.exercise.rest.seconds;
      return secs === null ? next : { ...next, phase: 'rest', rest: startCountdown(secs, e.now) };
    }
    case 'tick':
      return s.phase === 'rest' && s.rest && isOver(s.rest, e.now)
        ? { ...s, phase: 'work', rest: null, restEndedAt: s.rest.endsAt } : s;
    case 'addRest':
      return s.phase === 'rest' && s.rest ? { ...s, rest: extendCountdown(s.rest, e.seconds, e.now) } : s;
    case 'skipRest':
      return s.phase === 'rest' ? { ...s, ...idle, phase: 'work' } : s;
    case 'holdStart':
      return s.phase === 'work' ? { ...s, hold: runWatch(s.hold, e.now), restEndedAt: null } : s;
    case 'holdPause':
      return s.hold.startedAt === null ? s : { ...s, hold: pauseWatch(s.hold, e.now) };
    case 'holdReset':
      return { ...s, hold: emptyWatch };
    case 'swap':
      if (s.phase === 'warmup' || s.phase === 'cooldown' || item.variation === e.variation) return s;
      // The sheet's own exercise goes back to the sheet's own way of counting.
      return { ...s, hold: emptyWatch, items: patch(s, s.index, { variation: e.variation, ...(e.variation === 'main' ? { measure: item.exercise.target.kind } : {}) }) };
    case 'measure':
      return item.measure === e.measure ? s : { ...s, hold: emptyWatch, items: patch(s, s.index, { measure: e.measure }) };
    case 'edit': {
      const target = s.items[e.item];
      if (!target?.logs[e.set] || !valid(e.values)) return s;
      const logs = target.logs.map((l, n) => (n === e.set ? { ...l, kg: e.values.kg, reps: e.values.reps, seconds: e.values.seconds } : l));
      return { ...s, items: patch(s, e.item, { logs }) };
    }
    case 'remove': {
      const target = s.items[e.item];
      if (!target?.logs[e.set]) return s;
      const items = patch(s, e.item, { logs: target.logs.filter((_, n) => n !== e.set) });
      return e.item === s.index && s.phase === 'between' ? { ...s, items, phase: 'work' } : { ...s, items };
    }
    case 'extraSet':
      return s.phase === 'between' && item.sets < 20 ? { ...s, ...idle, phase: 'work', items: patch(s, s.index, { sets: item.logs.length + 1 }) } : s;
    case 'goTo': {
      const target = s.items[e.index];
      if (!target) return s;
      return { ...s, ...idle, index: e.index, phase: isComplete(target) ? 'between' : 'work', items: patch(s, e.index, { skipped: false }) };
    }
    case 'skipExercise':
      return s.phase === 'warmup' || s.phase === 'cooldown' ? s : moveOn({ ...s, items: patch(s, s.index, { skipped: true }) });
    case 'next':
      return s.phase === 'between' ? moveOn(s) : s;
    case 'coolDown':
      return { ...s, ...idle, phase: 'cooldown' };
    case 'finish':
      return { ...s, ...idle, phase: 'done', finishedAt: Math.max(e.now, s.startedAt) };
  }
}

export interface RecordSet extends SetValues { move: string; at: number }
export interface RecordExercise { name: string; target: string; sets: RecordSet[] }
/** A finished workout as kept in the history. */
export interface WorkoutRecord {
  id: string;
  date: string;
  weekday: Weekday;
  focus: string;
  startedAt: number;
  finishedAt: number;
  plannedSets: number;
  exercises: RecordExercise[];
}

export function toRecord(s: Session): WorkoutRecord {
  if (s.finishedAt === null) throw new Error('The workout is not finished.');
  return {
    id: s.id, date: s.date, weekday: s.weekday, focus: s.focus, startedAt: s.startedAt, finishedAt: s.finishedAt, plannedSets: plannedSets(s),
    exercises: s.items.filter((i) => i.logs.length).map((i) => ({
      name: i.exercise.moves.main.name, target: i.exercise.target.raw,
      sets: i.logs.map((l) => ({ move: i.exercise.moves[l.variation].name, kg: l.kg, reps: l.reps, seconds: l.seconds, at: l.at })),
    })),
  };
}

/** Checks a saved workout before resuming it. */
export function isSession(x: unknown): x is Session {
  const s = x as Session | null;
  return !!s && typeof s === 'object' && typeof s.id === 'string' && typeof s.startedAt === 'number' && Array.isArray(s.items) && s.items.length > 0 &&
    s.items.every((i) => isExercise(i.exercise) && Array.isArray(i.logs) && i.sets >= 1) && !!s.items[s.index] && !!s.hold &&
    ['warmup', 'work', 'rest', 'between', 'cooldown'].includes(s.phase) && (s.phase !== 'rest' || !!s.rest);
}
