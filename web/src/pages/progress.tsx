import { type FormEvent, useState } from 'react';
import { isWeek } from '../../../core/backup.ts';
import { isDay, longDate, shortDate } from '../../../core/dates.ts';
import { type WeekEntry, bests, daysDone, liftSeries, streak, trainingDays, weekFacts, weekSeries } from '../../../core/stats.ts';
import { duration } from '../../../core/timer.ts';
import { fromKg, toKg } from '../../../core/units.ts';
import { WEEKDAYS } from '../../../core/plan.ts';
import { LineChart } from '../chart.tsx';
import { useToday } from '../device.ts';
import { Link } from '../router.tsx';
import { deleteWeek, saveSettings, saveWeek, useHistory, usePlan, useStore } from '../store.ts';
import { Choice, Dialog, Title, plural, setText } from '../ui.tsx';

type Tab = 'weight' | 'waist' | 'hips' | 'lifts';

function WeekForm({ entry, onClose }: { entry: WeekEntry | null; onClose: () => void }) {
  const { weeks, records, settings } = useStore();
  const plan = usePlan();
  const today = useToday();
  const unit = settings.unit;
  const hipName = plan.days.flatMap((d) => d.exercises).find((e) => /hip thrust/i.test(e.moves.main.name))?.moves.main.name ?? null;
  const [week] = useState(() => { if (entry) return entry.week; let w = 1; while (weeks.some((x) => x.week === w)) w++; return w; });
  const kg = (v: number | null | undefined): string => (v === null || v === undefined ? '' : String(fromKg(v, unit)));
  const txt = (v: number | null | undefined): string => (v === null || v === undefined ? '' : String(v));
  const facts = weekFacts(records, entry?.date ?? today, hipName);
  const first = {
    date: entry?.date ?? today, weight: kg(entry?.weight), waist: txt(entry?.waist), hips: txt(entry?.hips),
    workouts: entry ? txt(entry.workouts) : String(facts.workouts), hipThrust: kg(entry ? entry.hipThrust : facts.hipThrust), sleep: txt(entry?.sleep), notes: entry?.notes ?? '',
  };
  const [v, setV] = useState(first);
  const [problem, setProblem] = useState('');
  const field = (k: Exclude<keyof typeof v, 'notes' | 'date'>, label: string, hint: string) => (
    <label className="text"><span>{label} <i>{hint}</i></span><input inputMode="decimal" autoComplete="off" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  const changeDate = (date: string): void => {
    const f = isDay(date) && !entry ? weekFacts(records, date, hipName) : null;
    setV({ ...v, date, ...(f ? { workouts: String(f.workouts), hipThrust: kg(f.hipThrust) } : {}) });
  };
  const send = (e: FormEvent): void => {
    e.preventDefault();
    const num = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));
    const weight = (k: 'weight' | 'hipThrust'): number | null => {
      if (entry && v[k] === first[k]) return entry[k];
      const x = num(v[k]);
      return x === null ? null : toKg(x, unit);
    };
    const w = { week, date: v.date, weight: weight('weight'), waist: num(v.waist), hips: num(v.hips), workouts: num(v.workouts), hipThrust: weight('hipThrust'), sleep: num(v.sleep), notes: v.notes.trim() };
    if (!isDay(w.date)) return setProblem('Choose a date.');
    if (!isWeek(w)) return setProblem('One of these numbers does not look right. Use plain numbers, and leave out anything you did not measure.');
    if (w.weight === null && w.waist === null && w.hips === null && w.sleep === null && w.hipThrust === null && !w.workouts && !w.notes) return setProblem('Fill in at least one thing.');
    saveWeek(w);
    onClose();
  };
  return (
    <Dialog title={`Week ${week}`} onClose={onClose}>
      <form className="weekform" onSubmit={send} noValidate>
        <label className="text"><span>Date</span><input type="date" value={v.date} max="2100-01-01" onChange={(e) => changeDate(e.target.value)} /></label>
        {field('weight', 'Weight', unit)}{field('waist', 'Waist', 'cm')}{field('hips', 'Hips', 'cm')}
        {field('workouts', 'Workouts', `of ${trainingDays(plan).size}`)}{field('hipThrust', 'Hip thrust best', unit)}{field('sleep', 'Sleep', 'hours')}
        <label className="text wide"><span>Notes</span><input value={v.notes} maxLength={500} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="action">
          {entry && <button type="button" className="line danger" onClick={() => { deleteWeek(week); onClose(); }}>Delete</button>}
          <button type="submit" className="big">Save week {week}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function Progress() {
  const plan = usePlan();
  const { settings } = useStore();
  const { records, weeks, sample } = useHistory();
  const today = useToday();
  const [tab, setTab] = useState<Tab>('weight');
  const [lift, setLift] = useState<string | null>(null);
  const [form, setForm] = useState<{ entry: WeekEntry | null } | null>(null);
  const [all, setAll] = useState(false);
  const [allHistory, setAllHistory] = useState(false);
  const [allWeeks, setAllWeeks] = useState(false);
  const unit = settings.unit;
  const days = trainingDays(plan);
  const top = [...bests(records).values()];
  const moves = top.map((b) => b.move).sort((a, b) => a.localeCompare(b));
  const heaviest = [...top].sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0));
  const chosen = lift && moves.includes(lift) ? lift : moves.find((m) => /hip thrust/i.test(m)) ?? moves[0] ?? null;
  const inUnit = (v: number): number => fromKg(v, unit);
  const series = tab === 'lifts' ? (chosen ? liftSeries(records, chosen) : null) : { metric: 'kg' as const, points: weekSeries(weeks, tab) };
  const weighs = tab === 'weight' || (tab === 'lifts' && series?.metric === 'kg');
  const chartUnit = weighs ? unit : tab === 'lifts' ? (series?.metric === 'seconds' ? 'sec' : 'reps') : 'cm';
  const points = (series?.points ?? []).map((p) => (weighs ? { ...p, value: inUnit(p.value) } : p));
  const title = tab === 'lifts' ? `Best set: ${chosen ?? ''}` : { weight: 'Body weight', waist: 'Waist', hips: 'Hips' }[tab];
  const history = [...records].sort((a, b) => b.startedAt - a.startedAt);
  const run = streak(records, days, today);
  const sorted = [...weeks].sort((a, b) => b.week - a.week);
  const empty = !records.length && !weeks.length;
  return (
    <div className="progress">
      <header className="pagehead">
        <Title>Progress</Title>
        {sample ? (
          <div className="sample" role="status"><p><b>This is sample history.</b> None of it is yours, and it is not saved.</p><button type="button" className="line" onClick={() => saveSettings({ sample: false })}>Remove sample history</button></div>
        ) : empty && (
          <div className="sample"><p>Nothing logged yet. Your workouts and weekly measurements will show up here.</p><button type="button" className="line" onClick={() => saveSettings({ sample: true })}>Load sample history</button></div>
        )}
      </header>
      <dl className="tally">
        <div><dd>{run}</dd><dt>training {run === 1 ? 'day' : 'days'} in a row</dt></div>
        <div><dd>{daysDone(records, today).size}<i>/{days.size}</i></dd><dt>done this week</dt></div>
        <div><dd>{records.length}</dd><dt>{records.length === 1 ? 'workout' : 'workouts'} in all</dt></div>
      </dl>
      <div className="cols">
        <section className="charts">
          <Choice label="Chart" value={tab} onChange={setTab} options={[['weight', 'Weight'], ['waist', 'Waist'], ['hips', 'Hips'], ['lifts', 'Best lifts']]} />
          {tab === 'lifts' && moves.length > 0 && <label className="text"><span>Exercise</span><select value={chosen ?? ''} onChange={(e) => setLift(e.target.value)}>{moves.map((m) => <option key={m}>{m}</option>)}</select></label>}
          {points.length ? <><h2>{title} <span>{chartUnit}</span></h2><LineChart key={`${tab}${chosen}${unit}`} points={points} unit={chartUnit} title={title} /></>
            : <p className="blank">{tab === 'lifts' ? 'Finish a workout to see your best lifts here.' : 'Add a week to see this chart.'}</p>}
        </section>
        <section className="weeks">
          <h2>Weekly entries</h2>
          {!sample && <button type="button" className="big" onClick={() => setForm({ entry: null })}>Add this week</button>}
          {sorted.length ? (
            <><ul className="weeklist">{sorted.slice(0, allWeeks ? undefined : 5).map((w) => {
              const bits = [w.weight !== null && `${inUnit(w.weight)} ${unit}`, w.waist !== null && `waist ${w.waist}`, w.hips !== null && `hips ${w.hips}`, w.workouts !== null && plural(w.workouts, 'workout'), w.hipThrust !== null && `hip thrust ${inUnit(w.hipThrust)} ${unit}`, w.sleep !== null && `${w.sleep} h sleep`].filter(Boolean).join(', ');
              const body = <><b>{w.week}</b><span><i>{longDate(w.date)}</i>{bits}{w.notes && <em>{w.notes}</em>}</span></>;
              return <li key={w.week}>{sample ? <div>{body}</div> : <button type="button" onClick={() => setForm({ entry: w })}><span className="sr">Change week </span>{body}</button>}</li>;
            })}</ul>{sorted.length > 5 && <button type="button" className="line" onClick={() => setAllWeeks(!allWeeks)}>{allWeeks ? 'Show fewer weeks' : `Show all ${sorted.length} weeks`}</button>}</>
          ) : <p className="blank">The plan has room for {plan.progressWeeks} weeks. Fill in only what you measured.</p>}
        </section>
      </div>
      {heaviest.length > 0 && (
        <section><h2>Personal bests</h2>
          <table className="bests"><thead><tr><th scope="col">Exercise</th><th scope="col">Best set</th><th scope="col">Date</th></tr></thead>
            <tbody>{heaviest.slice(0, all ? undefined : 8).map((b) => <tr key={b.move}><th scope="row">{b.move}</th><td>{setText(b, unit)}</td><td>{shortDate(b.date)}</td></tr>)}</tbody></table>
          {heaviest.length > 8 && <button type="button" className="line" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${heaviest.length}`}</button>}
        </section>
      )}
      {history.length > 0 && (
        <section><h2>History</h2>
          <ul className="history">{history.slice(0, allHistory ? undefined : 12).map((r) => (
            <li key={r.id}><Link to={`/history/${r.id}`} data-day={r.weekday}><i className="chip" aria-hidden="true" /><b>{r.focus}</b><span>{WEEKDAYS[r.weekday]?.slice(0, 3)}, {longDate(r.date)}</span><span>{r.exercises.reduce((k, e) => k + e.sets.length, 0)}/{r.plannedSets} sets, {duration(r.finishedAt - r.startedAt)}</span></Link></li>
          ))}</ul>
          {history.length > 12 && <button type="button" className="line" onClick={() => setAllHistory(!allHistory)}>{allHistory ? 'Show fewer workouts' : `Show all ${history.length} workouts`}</button>}
        </section>
      )}
      {form && <WeekForm entry={form.entry} onClose={() => setForm(null)} />}
    </div>
  );
}
