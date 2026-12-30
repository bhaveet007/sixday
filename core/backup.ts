// Backups: one JSON file with everything, or CSV files a spreadsheet can open. Everything read
// back in is checked field by field, because a file may have been edited by hand.
import { isDay } from './dates.ts';
import type { MealDay } from './diet.ts';
import { type Plan, WEEKDAYS, isPlan } from './plan.ts';
import type { RecordSet, WorkoutRecord } from './session.ts';
import type { WeekEntry } from './stats.ts';
import type { Unit } from './units.ts';

export interface Settings {
  unit: Unit;
  diet: 'egg' | 'veg';
  sound: boolean;
  vibrate: boolean;
  awake: boolean;
  sample: boolean;
}
export const defaultSettings: Settings = { unit: 'kg', diet: 'egg', sound: true, vibrate: true, awake: true, sample: false };

export interface Data {
  settings: Settings;
  records: WorkoutRecord[];
  weeks: WeekEntry[];
  meals: MealDay[];
  /** The visitor's own workbook, or null when the built-in plan is in use. */
  customPlan: Plan | null;
}

export class BackupError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x: unknown, max = 500): x is string => typeof x === 'string' && x.length <= max;
const num = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max;
const maybe = (x: unknown, max: number): x is number | null => x === null || num(x, max);
const list = <T>(x: unknown, test: (v: unknown) => v is T): x is T[] => Array.isArray(x) && x.length <= 20_000 && x.every(test);

const isSet = (x: unknown): x is RecordSet =>
  isObj(x) && text(x.move) && maybe(x.kg, 1000) && maybe(x.reps, 1000) && maybe(x.seconds, 36_000) && num(x.at, 1e14);
export const isRecord = (x: unknown): x is WorkoutRecord =>
  isObj(x) && text(x.id, 80) && x.id !== '' && isDay(x.date) && num(x.weekday, 6) && Number.isInteger(x.weekday) && text(x.focus) && num(x.startedAt, 1e14) && num(x.finishedAt, 1e14) &&
  num(x.plannedSets, 500) && list(x.exercises, (e): e is WorkoutRecord['exercises'][number] => isObj(e) && text(e.name) && text(e.target) && list(e.sets, isSet));
export const isWeek = (x: unknown): x is WeekEntry =>
  isObj(x) && num(x.week, 200) && Number.isInteger(x.week) && x.week >= 1 && isDay(x.date) && maybe(x.weight, 500) && maybe(x.waist, 300) &&
  maybe(x.hips, 300) && maybe(x.workouts, 7) && maybe(x.hipThrust, 600) && maybe(x.sleep, 24) && text(x.notes, 2000);
export const isMealDay = (x: unknown): x is MealDay =>
  isObj(x) && isDay(x.date) && (x.diet === 'egg' || x.diet === 'veg') && list(x.eaten, (m): m is string => text(m, 100));
export function readSettings(x: unknown): Settings {
  const s = isObj(x) ? x : {};
  const flag = (k: 'sound' | 'vibrate' | 'awake' | 'sample'): boolean => (typeof s[k] === 'boolean' ? (s[k] as boolean) : defaultSettings[k]);
  return {
    unit: s.unit === 'lb' ? 'lb' : 'kg', diet: s.diet === 'veg' ? 'veg' : 'egg',
    sound: flag('sound'), vibrate: flag('vibrate'), awake: flag('awake'), sample: flag('sample'),
  };
}

export const toJson = (d: Data, now: number): string =>
  JSON.stringify({ app: 'sixday', version: 1, exportedAt: new Date(now).toISOString(), ...d, settings: { ...d.settings, sample: false } }, null, 2);

export function fromJson(source: string): Data {
  let x: unknown;
  try { x = JSON.parse(source); } catch { throw new BackupError('This file is not a Sixday backup.'); }
  if (!isObj(x) || x.app !== 'sixday') throw new BackupError('This file is not a Sixday backup.');
  if (x.version !== 1) throw new BackupError('This backup was made by a newer version of Sixday. Update the app and try again.');
  if (!list(x.records, isRecord)) throw new BackupError('The workouts in this backup are damaged. Nothing was changed.');
  if (!list(x.weeks, isWeek)) throw new BackupError('The weekly entries in this backup are damaged. Nothing was changed.');
  if (!list(x.meals, isMealDay)) throw new BackupError('The meals in this backup are damaged. Nothing was changed.');
  if (x.customPlan !== null && !isPlan(x.customPlan)) throw new BackupError('The plan in this backup is damaged. Nothing was changed.');
  return { settings: { ...readSettings(x.settings), sample: false }, records: x.records, weeks: x.weeks, meals: x.meals, customPlan: x.customPlan };
}

// ---- CSV ----
type Value = string | number | null;
/** Text a spreadsheet would run as a formula gets a leading apostrophe, taken off again on import. */
const field = (v: Value): string => {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^['=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const sheet = (head: readonly string[], rows: Value[][]): string => [head.join(','), ...rows.map((r) => r.map(field).join(','))].join('\r\n') + '\r\n';

export function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = source.replace(/^\ufeff/, '');
  const endCell = (): void => { row.push(cell.replace(/^'(?=['=+\-@\t\r])/, '')); cell = ''; };
  const endRow = (): void => { endCell(); if (row.some((c) => c !== '')) rows.push(row); row = []; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') endCell();
    else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  endRow();
  return rows;
}

const SETS = ['workout_id', 'date', 'day', 'focus', 'started_at', 'finished_at', 'planned_sets', 'exercise', 'target', 'move', 'set', 'weight_kg', 'reps', 'seconds', 'logged_at'] as const;
const WEEKS = ['week', 'date', 'weight_kg', 'waist_cm', 'hips_cm', 'workouts', 'hip_thrust_best_kg', 'sleep_hours', 'notes'] as const;
const MEALS = ['date', 'diet', 'meal'] as const;
const iso = (ms: number): string => new Date(ms).toISOString();

export const setsCsv = (records: WorkoutRecord[]): string => sheet(SETS, records.flatMap((r) => r.exercises.flatMap((e) => e.sets.map((s, n): Value[] => [
  r.id, r.date, WEEKDAYS[r.weekday] ?? '', r.focus, iso(r.startedAt), iso(r.finishedAt), r.plannedSets, e.name, e.target, s.move, n + 1, s.kg, s.reps, s.seconds, iso(s.at)]))));
export const weeksCsv = (weeks: WeekEntry[]): string => sheet(WEEKS, weeks.map((w) => [w.week, w.date, w.weight, w.waist, w.hips, w.workouts, w.hipThrust, w.sleep, w.notes]));
export const mealsCsv = (meals: MealDay[]): string => sheet(MEALS, meals.flatMap((d) => d.eaten.map((m): Value[] => [d.date, d.diet === 'egg' ? 'eggetarian' : 'vegetarian', m])));

export type CsvImport = Partial<Pick<Data, 'records' | 'weeks' | 'meals'>>;

/** Works out from the headings which of the three files this is. */
export function fromCsv(source: string): CsvImport {
  const [head = [], ...rows] = parseCsv(source);
  const names = head.map((h) => h.trim().toLowerCase());
  const has = (cols: readonly string[]): boolean => cols.every((c) => names.includes(c));
  const get = (row: string[], c: string): string => row[names.indexOf(c)] ?? '';
  const n = (row: string[], c: string): number | null => { const v = get(row, c).trim(); return v === '' ? null : Number(v); };
  const bad = (line: number): never => { throw new BackupError(`Line ${line + 2} of this CSV file has a value that does not fit. Nothing was changed.`); };

  if (has(SETS)) {
    const out = new Map<string, WorkoutRecord>();
    for (const [i, row] of rows.entries()) {
      const id = get(row, 'workout_id');
      let r = out.get(id);
      if (!r) {
        r = {
          id, date: get(row, 'date'), weekday: WEEKDAYS.findIndex((d) => d === get(row, 'day')), focus: get(row, 'focus'),
          startedAt: Date.parse(get(row, 'started_at')), finishedAt: Date.parse(get(row, 'finished_at')), plannedSets: n(row, 'planned_sets') ?? 0, exercises: [],
        };
        out.set(id, r);
      }
      const name = get(row, 'exercise');
      let e = r.exercises.find((x) => x.name === name);
      if (!e) { e = { name, target: get(row, 'target'), sets: [] }; r.exercises.push(e); }
      e.sets.push({ move: get(row, 'move'), kg: n(row, 'weight_kg'), reps: n(row, 'reps'), seconds: n(row, 'seconds'), at: Date.parse(get(row, 'logged_at')) });
      if (!isRecord(r)) bad(i);
    }
    return { records: [...out.values()] };
  }
  if (has(WEEKS)) {
    return { weeks: rows.map((row, i) => {
      const w = {
        week: n(row, 'week'), date: get(row, 'date'), weight: n(row, 'weight_kg'), waist: n(row, 'waist_cm'), hips: n(row, 'hips_cm'),
        workouts: n(row, 'workouts'), hipThrust: n(row, 'hip_thrust_best_kg'), sleep: n(row, 'sleep_hours'), notes: get(row, 'notes'),
      };
      return isWeek(w) ? w : bad(i);
    }) };
  }
  if (has(MEALS)) {
    const out = new Map<string, MealDay>();
    for (const [i, row] of rows.entries()) {
      const date = get(row, 'date');
      const diet = get(row, 'diet');
      if (!isDay(date) || !['eggetarian', 'vegetarian'].includes(diet)) bad(i);
      const d = out.get(date) ?? { date, diet: diet === 'vegetarian' ? 'veg' : 'egg', eaten: [] };
      if (!d.eaten.includes(get(row, 'meal'))) d.eaten.push(get(row, 'meal'));
      out.set(date, d);
    }
    return { meals: [...out.values()] };
  }
  throw new BackupError('The headings in this CSV file do not match a Sixday export.');
}

/** Adds rows from a CSV file; a row with the same key replaces the old one. */
export function mergeBy<T>(old: T[], add: T[], key: (t: T) => string | number): T[] {
  const map = new Map(old.map((x) => [key(x), x]));
  for (const x of add) map.set(key(x), x);
  return [...map.values()];
}
