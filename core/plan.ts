// The shape of the plan once it has left the spreadsheet, and the readers for its short notations.

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
/** 0 is Monday, 6 is Sunday. */
export type Weekday = number;

export type Scope = 'each leg' | 'each side' | 'each arm' | 'total' | null;

/** What to do in one set. For time targets low and high are seconds. */
export interface Target {
  raw: string;
  kind: 'reps' | 'time';
  low: number;
  high: number;
  scope: Scope;
}

export interface Rest {
  raw: string;
  /** null when the sheet says no rest is needed. */
  seconds: number | null;
}

export type Variation = 'main' | 'easier' | 'harder';

export interface Move {
  name: string;
  /** YouTube video id. */
  video: string;
}

export interface Exercise {
  slot: number;
  moves: Record<Variation, Move>;
  worksOn: string;
  sets: number;
  target: Target;
  pause: string;
  rest: Rest;
}

export interface DayPlan {
  weekday: Weekday;
  focus: string;
  /** Text for a day with no exercises. */
  note: string;
  exercises: Exercise[];
}

export interface GuideItem { label: string; text: string }
export interface GuideSection { title: string; items: GuideItem[] }
export interface Clip { title: string; video: string }

export type DietKind = 'egg' | 'veg';
export interface Food { text: string; kcal: number; protein: number }
export interface Meal { name: string; egg: Food; veg: Food }
export interface DietDay { weekday: Weekday; meals: Meal[] }

export interface Plan {
  schema: 1;
  title: string;
  summary: string;
  days: DayPlan[];
  warmup: Clip & { text: string };
  cooldown: Clip;
  guide: GuideSection[];
  diet: { days: DietDay[]; notes: string[] };
  progressWeeks: number;
}

const clean = (s: string): string => s.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, ' ').trim();

export function parseTarget(input: string): Target | null {
  const raw = clean(input);
  const m = /^(\d+)(?:\s*(?:-|to)\s*(\d+))?\s*(reps?|secs?|seconds?|s|mins?|minutes?)?\.?\s*(each leg|each side|each arm|per leg|per side|per arm|total)?$/i.exec(raw);
  if (!m) return null;
  const unit = (m[3] ?? '').toLowerCase();
  const time = /^(s|m)/.test(unit);
  const scale = unit.startsWith('m') ? 60 : 1;
  const low = Number(m[1]) * scale;
  const high = Number(m[2] ?? m[1]) * scale;
  if (low < 1 || high < low || high > (time ? 7200 : 200)) return null;
  const scope = (m[4]?.toLowerCase().replace('per', 'each') ?? null) as Scope;
  return { raw, kind: time ? 'time' : 'reps', low, high, scope };
}

export function parseRest(input: string): Rest | null {
  const raw = clean(input);
  if (/^(not needed|no rest|none|-|0|0 sec)$/i.test(raw)) return { raw, seconds: null };
  const m = /^(\d+)(?:\s*(?:-|to)\s*(\d+))?\s*(secs?|seconds?|s|mins?|minutes?)\.?$/i.exec(raw);
  if (!m) return null;
  // For a range such as "60-90 sec" the timer runs to the shorter end; it can be extended.
  const seconds = Number(m[1]) * (/^m/i.test(m[3] ?? '') ? 60 : 1);
  return seconds > 0 && seconds <= 900 ? { raw, seconds } : null;
}

/** The video id in any common YouTube address, or null. */
export function youtubeId(url: string): string | null {
  const m = /^(?:https?:\/\/)?(?:(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i.exec(url.trim());
  return m?.[1] ?? null;
}

export const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;
export const embedUrl = (id: string): string => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;

export const dayTotalSets = (d: DayPlan): number => d.exercises.reduce((n, e) => n + e.sets, 0);
export const isRestDay = (d: DayPlan): boolean => d.exercises.length === 0;

/** Guide rows are looked up by what they talk about, so a reworded sheet still works. */
export function guideItem(plan: Plan, pattern: RegExp): GuideItem | null {
  for (const s of plan.guide) for (const i of s.items) if (pattern.test(i.label)) return i;
  return null;
}
export const safetyItems = (plan: Plan): GuideItem[] =>
  [guideItem(plan, /^stop/i), guideItem(plan, /^check/i)].filter((i): i is GuideItem => i !== null);

/** The sheet's advice for beginners, with its number of sets when it names one. */
export function beginnerAdvice(plan: Plan): { text: string; sets: number } | null {
  const item = guideItem(plan, /beginner/i);
  const m = item && /(\d+) sets?/i.exec(item.text);
  return item && m && /easier/i.test(item.text) ? { text: item.text, sets: Number(m[1]) } : null;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === 'string' && x.length < 5000;
const count = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max;
const listOf = (x: unknown, test: (v: unknown) => boolean, max = 60): boolean => Array.isArray(x) && x.length <= max && x.every(test);
const vid = (x: unknown): boolean => str(x) && /^[\w-]{11}$/.test(x);

export const isTarget = (x: unknown): x is Target =>
  isObj(x) && str(x.raw) && (x.kind === 'reps' || x.kind === 'time') && count(x.low, 7200) && count(x.high, 7200) &&
  (x.scope === null || str(x.scope));
const isRest = (x: unknown): boolean => isObj(x) && str(x.raw) && (x.seconds === null || count(x.seconds, 900));
const isMove = (x: unknown): boolean => isObj(x) && str(x.name) && vid(x.video);
export const isExercise = (x: unknown): x is Exercise =>
  isObj(x) && count(x.slot, 99) && isObj(x.moves) && isMove(x.moves.main) && isMove(x.moves.easier) && isMove(x.moves.harder) &&
  str(x.worksOn) && count(x.sets, 20) && x.sets >= 1 && isTarget(x.target) && str(x.pause) && isRest(x.rest);
const isDay = (x: unknown): boolean =>
  isObj(x) && count(x.weekday, 6) && str(x.focus) && str(x.note) && listOf(x.exercises, isExercise);
const isFood = (x: unknown): boolean => isObj(x) && str(x.text) && count(x.kcal, 5000) && count(x.protein, 500);
const isMeal = (x: unknown): boolean => isObj(x) && str(x.name) && isFood(x.egg) && isFood(x.veg);
const isItem = (x: unknown): boolean => isObj(x) && str(x.label) && str(x.text);

/** Checks a plan that came from storage or a backup file before the app trusts it. */
export function isPlan(x: unknown): x is Plan {
  return isObj(x) && x.schema === 1 && str(x.title) && str(x.summary) &&
    listOf(x.days, isDay, 7) && (x.days as DayPlan[]).length === 7 && (x.days as DayPlan[]).every((d, i) => d.weekday === i) &&
    isObj(x.warmup) && str(x.warmup.text) && str(x.warmup.title) && vid(x.warmup.video) &&
    isObj(x.cooldown) && str(x.cooldown.title) && vid(x.cooldown.video) &&
    listOf(x.guide, (s) => isObj(s) && str(s.title) && listOf(s.items, isItem)) &&
    isObj(x.diet) && listOf(x.diet.notes, str) &&
    listOf(x.diet.days, (d) => isObj(d) && count(d.weekday, 6) && listOf(d.meals, isMeal), 7) &&
    (x.diet.days as DietDay[]).length === 7 && (x.diet.days as DietDay[]).every((d, i) => d.weekday === i) &&
    count(x.progressWeeks, 200);
}
