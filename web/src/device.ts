// Sound, vibration and keeping the screen on. Each is a bonus: when a browser lacks one, nothing breaks.
import { useEffect, useState } from 'react';
import { localDay } from '../../core/dates.ts';
import { getState } from './store.ts';

let audio: AudioContext | null = null;
/** Browsers only allow sound after a tap, so this is called from the buttons that lead to a timer. */
export function unlockSound(): void {
  if (!getState().settings.sound || !('AudioContext' in window)) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
}
export function signal(strong = true): void {
  const { sound, vibrate } = getState().settings;
  if (vibrate) navigator.vibrate?.(strong ? [250, 120, 250] : 120);
  if (!sound || audio?.state !== 'running') return;
  for (const [at, hz] of strong ? [[0, 660], [0.2, 660], [0.4, 990]] as const : [[0, 660]] as const) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const t = audio.currentTime + at;
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  }
}

export function useWakeLock(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let ended = false;
    // The browser drops the lock whenever the page is hidden, so it is asked for again on return.
    const ask = (): void => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { if (ended) void l.release(); else lock = l; }, () => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { ended = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => undefined); };
  }, [on]);
}

/** The current time, refreshed while something is counting and at once when the page wakes up. */
export function useNow(active: boolean, every = 200): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const read = (): void => setNow(Date.now());
    read();
    const id = setInterval(read, every);
    document.addEventListener('visibilitychange', read);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', read); };
  }, [active, every]);
  return now;
}
/** Today's date, which moves on by itself if the app is left open past midnight. */
export function useToday(): string {
  const [day, setDay] = useState(() => localDay(Date.now()));
  useEffect(() => {
    const read = (): void => setDay(localDay(Date.now()));
    const id = setInterval(read, 30_000);
    document.addEventListener('visibilitychange', read);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', read); };
  }, []);
  return day;
}
export function useOnline(): boolean {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const read = (): void => setOn(navigator.onLine);
    addEventListener('online', read);
    addEventListener('offline', read);
    return () => { removeEventListener('online', read); removeEventListener('offline', read); };
  }, []);
  return on;
}
