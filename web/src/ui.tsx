import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { type Measure } from '../../core/session.ts';
import { type Exercise, type Move, type Target, type Variation, WEEKDAYS, embedUrl, watchUrl } from '../../core/plan.ts';
import type { RecordSet } from '../../core/session.ts';
import { spoken } from '../../core/timer.ts';
import { type Unit, weightText } from '../../core/units.ts';
import { useOnline } from './device.ts';

export const VARIATIONS: readonly Variation[] = ['easier', 'main', 'harder'];
export const variationLabel: Record<Variation, string> = { easier: 'Easier', main: 'From the plan', harder: 'Harder' };

/** "10 each leg" becomes a number to read across the room and the words that go with it. */
export function targetParts(t: Target): { figure: string; words: string } {
  const m = /^([\d\s-]+?)\s*(\D*)$/.exec(t.raw);
  const words = m?.[2] ?? '';
  return { figure: m?.[1] ?? t.raw, words: t.kind === 'time' ? words : words ? `reps ${words}` : 'reps' };
}
export const targetText = (t: Target): string => { const p = targetParts(t); return `${p.figure} ${p.words}`; };
export const setsText = (sets: number, t: Target): string => (sets === 1 ? targetText(t) : `${sets} sets of ${targetText(t)}`);
export function setText(s: Pick<RecordSet, 'kg' | 'reps' | 'seconds'>, unit: Unit): string {
  const amount = s.seconds ? spoken(s.seconds) : `${s.reps ?? 0} reps`;
  return s.kg ? `${weightText(s.kg, unit)} × ${s.seconds ? amount : s.reps}` : amount;
}
export const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : one.endsWith('try') ? one.replace(/y$/, 'ies') : `${one}s`}`;

/** The first screen heading takes focus after a move, so a keyboard or screen reader starts in the right place. */
export function Title({ children, focusKey }: { children: ReactNode; focusKey?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [focusKey]);
  return <h1 ref={ref} tabIndex={-1}>{children}</h1>;
}

/** Nothing is asked of YouTube until play is pressed; until then this is only a drawn panel. */
export function Video({ move, compact = false }: { move: Move; compact?: boolean }) {
  const [playing, setPlaying] = useState(false);
  const online = useOnline();
  return (
    <figure className={`video${compact ? ' compact' : ''}${playing ? ' playing' : ''}`}>
      {playing ? (
        <iframe src={embedUrl(move.video)} title={`Video: ${move.name}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
      ) : (
        <button type="button" className="poster" onClick={() => setPlaying(true)} disabled={!online} aria-label={`Play video: ${move.name}`}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 6v36l30-18z" fill="currentColor" /></svg>
          <span>{online ? 'Play video' : 'Videos need a connection'}</span>
        </button>
      )}
      <figcaption><a href={watchUrl(move.video)} target="_blank" rel="noopener">Watch on YouTube<span className="sr"> (opens a new tab): {move.name}</span></a></figcaption>
    </figure>
  );
}

export function Choice<T extends string>({ label, value, options, onChange, hideLabel = true }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend className={hideLabel ? 'sr' : ''}>{label}</legend>
      <div>{options.map(([v, text]) => (
        <label key={v}><input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span></label>
      ))}</div>
    </fieldset>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog">
        <header><h2 id={id}>{title}</h2><button type="button" className="plain" onClick={onClose}>Close</button></header>
        {children}
      </div>
    </dialog>
  );
}

export function VariationPicker({ exercise, value, measure, onChange, onMeasure }: { exercise: Exercise; value: Variation; measure?: Measure; onChange: (v: Variation) => void; onMeasure?: (m: Measure) => void }) {
  const name = useId();
  return (
    <>
      <fieldset className="variations">
        <legend className="sr">Which version</legend>
        {VARIATIONS.map((v) => (
          <label key={v}><input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} /><span><small>{variationLabel[v]}</small>{exercise.moves[v].name}</span></label>
        ))}
      </fieldset>
      {onMeasure && measure && value !== 'main' && (
        <div className="count-in">
          <p>The plan gives one target for all three versions: {setsText(exercise.sets, exercise.target)}. If this one is a hold, or the other way round, change how you count it.</p>
          <Choice label="Count it in" hideLabel={false} value={measure} options={[['reps', 'Reps'], ['time', 'Seconds']]} onChange={onMeasure} />
        </div>
      )}
    </>
  );
}

const PLATE = [100, 100, 92, 84, 76, 68];
/** The week as a loaded bar: one plate per training day, filled in once it is done. */
export function WeekBar({ selected, today, done, training, onPick, label }: { selected: number; today: number; done: Set<number>; training: Set<number>; onPick: (d: number) => void; label: string }) {
  return (
    <div className="weekbar" role="group" aria-label={label}>
      <span className="bar" aria-hidden="true" />
      {WEEKDAYS.map((name, d) => {
        const works = training.has(d);
        return (
          <button key={name} type="button" data-day={d} className={`${works ? 'plate' : 'collar'}${done.has(d) ? ' done' : ''}`} aria-pressed={selected === d} onClick={() => onPick(d)}>
            <span className="disc" style={{ height: works ? `${PLATE[d] ?? 68}%` : undefined }}>
              {done.has(d) && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 7" fill="none" stroke="currentColor" strokeWidth="4" /></svg>}
            </span>
            <span className="name" aria-hidden="true">{name.slice(0, 3)}</span>
            <span className="sr">{name}{works ? '' : ', rest'}{done.has(d) && ', done'}{today === d && ', today'}</span>
            {today === d && <span className="now" aria-hidden="true">Today</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SetTable({ sets, unit }: { sets: RecordSet[]; unit: Unit }) {
  return <ol className="setlist">{sets.map((s, i) => <li key={i}>{setText(s, unit)}</li>)}</ol>;
}
