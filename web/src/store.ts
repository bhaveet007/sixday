// Everything the screens read, held in memory and written through to IndexedDB.
import { useSyncExternalStore } from 'react';
import { type CsvImport, type Data, type Settings, defaultSettings, isMealDay, isRecord, isWeek, mergeBy, readSettings } from '../../core/backup.ts';
import { localDay } from '../../core/dates.ts';
import type { MealDay } from '../../core/diet.ts';
import { type Plan, isPlan } from '../../core/plan.ts';
import { sampleHistory } from '../../core/sample.ts';
import { type Session, type SessionEvent, type WorkoutRecord, isSession, step, toRecord } from '../../core/session.ts';
import type { WeekEntry } from '../../core/stats.ts';
import { type Write, readAll, write } from './db.ts';
import builtIn from './plan.json';

export interface State extends Data {
  ready: boolean;
  session: Session | null;
  /** Set when the browser refuses to save. */
  saveProblem: string | null;
  update: ServiceWorkerRegistration | null;
}

const builtInPlan = builtIn as unknown as Plan;
let state: State = { ready: false, session: null, saveProblem: null, update: null, settings: defaultSettings, records: [], weeks: [], meals: [], customPlan: null };
const listeners = new Set<() => void>();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('sixday') : null;

function set(change: Partial<State>): void {
  state = { ...state, ...change };
  for (const l of listeners) l();
}
function save(change: Partial<State>, writes: Write[]): void {
  set(change);
  write(writes).then(
    () => { channel?.postMessage('changed'); if (state.saveProblem) set({ saveProblem: null }); },
    () => set({ saveProblem: 'This browser is not letting Sixday save. What you log now will be lost when you close the page. Private windows and full storage are the usual causes.' }),
  );
}

export const getState = (): State => state;
export const useStore = (): State => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getState);
export const usePlan = (): Plan => useStore().customPlan ?? builtInPlan;
export const currentPlan = (): Plan => state.customPlan ?? builtInPlan;

let sampleCache: { key: Plan; day: string; data: ReturnType<typeof sampleHistory> } | null = null;
/** History for the progress screens: the sample while it is switched on, otherwise the real thing. */
export function useHistory(): { records: WorkoutRecord[]; weeks: WeekEntry[]; sample: boolean } {
  const s = useStore();
  const plan = usePlan();
  if (!s.settings.sample) return { records: s.records, weeks: s.weeks, sample: false };
  const day = localDay(Date.now());
  if (sampleCache?.key !== plan || sampleCache.day !== day) sampleCache = { key: plan, day, data: sampleHistory(plan, day) };
  return { ...sampleCache.data, sample: true };
}

export async function load(): Promise<void> {
  try {
    const d = await readAll();
    set({
      ready: true, settings: readSettings(d.kv.settings), session: isSession(d.kv.session) ? d.kv.session : null,
      customPlan: isPlan(d.kv.plan) ? d.kv.plan : null,
      records: d.records.filter(isRecord), weeks: d.weeks.filter(isWeek), meals: d.meals.filter(isMealDay),
    });
  } catch {
    set({ ready: true, saveProblem: 'This browser is not letting Sixday save, so nothing you log will be kept. Try a normal window instead of a private one.' });
  }
}
channel?.addEventListener('message', () => void load());

export const setUpdate = (update: ServiceWorkerRegistration | null): void => set({ update });
export function saveSettings(change: Partial<Settings>): void {
  const settings = { ...state.settings, ...change };
  save({ settings }, [{ store: 'kv', key: 'settings', put: settings }]);
}
export function setSession(session: Session | null): void {
  save({ session }, [session ? { store: 'kv', key: 'session', put: session } : { store: 'kv', remove: 'session' }]);
}
export function dispatch(event: SessionEvent): void {
  if (!state.session) return;
  const next = step(state.session, event);
  if (next !== state.session) setSession(next);
}
/** Moves the finished workout into the history in one step, so it can be neither lost nor doubled. */
export function finishSession(now: number): WorkoutRecord | null {
  if (!state.session) return null;
  const record = toRecord(step(state.session, { type: 'finish', now }));
  if (!record.exercises.length) return null;
  const settings = { ...state.settings, sample: false };
  save({ session: null, settings, records: mergeBy(state.records, [record], (r) => r.id) },
    [{ store: 'records', put: record }, { store: 'kv', remove: 'session' }, { store: 'kv', key: 'settings', put: settings }]);
  navigator.storage?.persist?.().catch(() => undefined);
  return record;
}
export const deleteRecord = (id: string): void => save({ records: state.records.filter((r) => r.id !== id) }, [{ store: 'records', remove: id }]);
export const saveWeek = (w: WeekEntry): void => save({ weeks: mergeBy(state.weeks, [w], (x) => x.week) }, [{ store: 'weeks', put: w }]);
export const deleteWeek = (week: number): void => save({ weeks: state.weeks.filter((w) => w.week !== week) }, [{ store: 'weeks', remove: week }]);
export const saveMeals = (d: MealDay): void => save({ meals: mergeBy(state.meals, [d], (x) => x.date) }, [{ store: 'meals', put: d }]);
/** Weeks from a workbook only fill gaps; they never replace what was typed in the app. */
export function loadPlan(plan: Plan | null, weeks: WeekEntry[] = []): number {
  const added = weeks.filter((w) => !state.weeks.some((x) => x.week === w.week));
  save({ customPlan: plan, weeks: [...state.weeks, ...added] },
    [plan ? { store: 'kv', key: 'plan', put: plan } : { store: 'kv', remove: 'plan' }, ...added.map((w): Write => ({ store: 'weeks', put: w }))]);
  return added.length;
}
export function replaceAll(d: Data): void {
  save(d, [
    { store: 'records', clear: true }, { store: 'weeks', clear: true }, { store: 'meals', clear: true },
    { store: 'kv', key: 'settings', put: d.settings }, d.customPlan ? { store: 'kv', key: 'plan', put: d.customPlan } : { store: 'kv', remove: 'plan' },
    ...d.records.map((r): Write => ({ store: 'records', put: r })), ...d.weeks.map((w): Write => ({ store: 'weeks', put: w })), ...d.meals.map((m): Write => ({ store: 'meals', put: m })),
  ]);
}
export function addCsv(d: CsvImport): void {
  save({
    records: mergeBy(state.records, d.records ?? [], (r) => r.id), weeks: mergeBy(state.weeks, d.weeks ?? [], (w) => w.week), meals: mergeBy(state.meals, d.meals ?? [], (m) => m.date),
  }, [...(d.records ?? []).map((r): Write => ({ store: 'records', put: r })), ...(d.weeks ?? []).map((w): Write => ({ store: 'weeks', put: w })), ...(d.meals ?? []).map((m): Write => ({ store: 'meals', put: m }))]);
}
export const eraseAll = (): void => save({ settings: defaultSettings, records: [], weeks: [], meals: [], customPlan: null, session: null },
  (['kv', 'records', 'weeks', 'meals'] as const).map((store) => ({ store, clear: true })));
