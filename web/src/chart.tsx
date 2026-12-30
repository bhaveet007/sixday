import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { daysBetween, longDate, shortDate } from '../../core/dates.ts';
import type { Point } from '../../core/stats.ts';

const H = 260;
const M = { top: 28, right: 20, bottom: 30, left: 46 };

/** Round steps that cover the data without pretending small changes are large ones. */
export function ticks(min: number, max: number): number[] {
  const span = Math.max(max - min, max * 0.04, 1);
  const raw = span / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw) ?? raw;
  const from = Math.floor(min / s) * s;
  const out = [from];
  while ((out.at(-1) ?? 0) < max) out.push(Math.round(((out.at(-1) ?? 0) + s) * 1000) / 1000);
  if (out.length < 2) out.push(from + s);
  return out;
}

export function LineChart({ points, unit, title }: { points: Point[]; unit: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  const values = points.map((p) => p.value);
  const ys = ticks(Math.min(...values), Math.max(...values));
  const [lo, hi] = [ys[0] ?? 0, ys.at(-1) ?? 1];
  const days = daysBetween(first.date, last.date);
  const w = Math.max(width - M.left - M.right, 10);
  const h = H - M.top - M.bottom;
  const x = (p: Point): number => M.left + (days ? (daysBetween(first.date, p.date) / days) * w : w / 2);
  const y = (v: number): number => M.top + h - ((v - lo) / (hi - lo)) * h;
  const shown = at === null ? null : points[at];
  const move = (e: PointerEvent<SVGSVGElement>): void => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAt(points.reduce((best, p, i) => (Math.abs(x(p) - px) < Math.abs(x(points[best] ?? first) - px) ? i : best), 0));
  };
  const key = (e: KeyboardEvent): void => {
    const now = at ?? points.length - 1;
    const next = { ArrowLeft: now - 1, ArrowRight: at === null ? now : now + 1, Home: 0, End: points.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setAt(Math.min(points.length - 1, Math.max(0, next)));
  };
  const marks = days ? [first, ...(w > 420 ? [points[Math.round((points.length - 1) / 2)] ?? first] : []), last].filter((p, i, a) => a.indexOf(p) === i) : [first];
  const say = (p: Point): string => `${longDate(p.date)}: ${p.value} ${unit}`;
  return (
    <div className="chart" ref={box}>
      {width > 0 && (
        <svg width={width} height={H} role="img" tabIndex={0} aria-label={`${title}. ${points.length} entries, from ${say(first)} to ${say(last)}. Use the arrow keys to read each one.`}
          onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
          {ys.map((v) => <g key={v}><line className="grid" x1={M.left} x2={M.left + w} y1={y(v)} y2={y(v)} /><text x={M.left - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
          {marks.map((p, i) => <text key={p.date} x={x(p)} y={H - 8} textAnchor={!days ? 'middle' : i === 0 ? 'start' : i === marks.length - 1 ? 'end' : 'middle'}>{shortDate(p.date)}</text>)}
          {shown && <line className="cross" x1={x(shown)} x2={x(shown)} y1={M.top} y2={M.top + h} />}
          <polyline className="series" points={points.map((p) => `${x(p)},${y(p.value)}`).join(' ')} />
          {points.map((p, i) => <circle key={p.date} className="dot" cx={x(p)} cy={y(p.value)} r={i === at ? 6.5 : 4} />)}
          {!shown && <text className="end" x={x(last)} y={y(last.value) - 12} textAnchor={days ? 'end' : 'middle'}>{last.value} {unit}</text>}
        </svg>
      )}
      {shown && <div className="tip" style={{ left: Math.min(Math.max(x(shown), 70), width - 70) }}><b>{shown.value} {unit}</b> {shortDate(shown.date)}</div>}
      <div className="sr" aria-live="polite">{shown ? say(shown) : ''}</div>
      <details className="as-table"><summary>Show as a table</summary>
        <table><thead><tr><th scope="col">Date</th><th scope="col">{title} ({unit})</th></tr></thead><tbody>{[...points].reverse().map((p) => <tr key={p.date}><td>{longDate(p.date)}</td><td>{p.value}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}
