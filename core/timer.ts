// Timers are stored as moments in time, never as a running count, so a phone that slept or a
// tab that was suspended shows the right number the instant it wakes.
export interface Countdown { endsAt: number; total: number }
/** A stopwatch: time banked by earlier runs, plus the moment the current run began. */
export interface Stopwatch { banked: number; startedAt: number | null }

export const startCountdown = (seconds: number, now: number): Countdown => ({ endsAt: now + seconds * 1000, total: seconds });
export const extendCountdown = (c: Countdown, seconds: number, now: number): Countdown =>
  ({ endsAt: Math.max(c.endsAt, now) + seconds * 1000, total: c.total + seconds });
/** Never more than the full length, even if the device clock was moved back. */
export const remainingMs = (c: Countdown, now: number): number => Math.min(c.total * 1000, Math.max(0, c.endsAt - now));
export const isOver = (c: Countdown, now: number): boolean => now >= c.endsAt;

export const emptyWatch: Stopwatch = { banked: 0, startedAt: null };
export const elapsedMs = (w: Stopwatch, now: number): number => w.banked + (w.startedAt === null ? 0 : Math.max(0, now - w.startedAt));
export const runWatch = (w: Stopwatch, now: number): Stopwatch => (w.startedAt === null ? { ...w, startedAt: now } : w);
export const pauseWatch = (w: Stopwatch, now: number): Stopwatch => ({ banked: elapsedMs(w, now), startedAt: null });

/** 95 -> "1:35". A countdown rounds up so it reads 0:00 only when it is over. */
export function clock(ms: number, round: 'up' | 'down' = 'down'): string {
  const s = Math.max(0, round === 'up' ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}
export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
/** Seconds as a person would say them: 45 sec, 20 min, 1 min 30 sec. */
export function spoken(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (seconds < 90 && s) return `${Math.round(seconds)} sec`;
  return [m ? `${m} min` : '', s ? `${s} sec` : ''].filter(Boolean).join(' ') || '0 sec';
}
