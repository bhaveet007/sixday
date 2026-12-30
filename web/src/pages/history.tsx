import { useState } from 'react';
import { longDate } from '../../../core/dates.ts';
import { WEEKDAYS } from '../../../core/plan.ts';
import { newBests } from '../../../core/stats.ts';
import { duration } from '../../../core/timer.ts';
import { Link, go } from '../router.tsx';
import { deleteRecord, useHistory, useStore } from '../store.ts';
import { Dialog, Title, setText } from '../ui.tsx';

export function History({ id }: { id: string }) {
  const { records } = useHistory();
  const { settings } = useStore();
  const [asking, setAsking] = useState(false);
  const [fresh] = useState(() => location.search === '?done');
  const r = records.find((x) => x.id === id);
  if (!r) return <div className="page"><Title>Workout not found</Title><p className="lead">It may have been deleted. <Link to="/progress">Go to Progress</Link></p></div>;
  const sets = r.exercises.reduce((n, e) => n + e.sets.length, 0);
  const better = newBests(r, records);
  const unit = settings.unit;
  return (
    <div className="summary" data-day={r.weekday}>
      <section className="field hero">
        <p className="when">{WEEKDAYS[r.weekday]}, {longDate(r.date)}</p>
        <Title>{fresh ? 'Workout done' : r.focus}</Title>
        <dl className="tally">
          <div><dd>{sets}<i>/{r.plannedSets}</i></dd><dt>sets</dt></div>
          <div><dd>{Math.max(1, Math.round((r.finishedAt - r.startedAt) / 60_000))}</dd><dt>minutes</dt></div>
          <div><dd>{better.length}</dd><dt>new {better.length === 1 ? 'best' : 'bests'}</dt></div>
        </dl>
        {fresh && <button type="button" className="big" onClick={() => go('/diet')}>Tick off your meals</button>}
      </section>
      <div className="main">
        {better.length > 0 && <><h2>New bests</h2><ul className="better">{better.map(({ now, before }) => <li key={now.move}><b>{now.move}</b><span>{setText(now, unit)}</span><i>was {setText(before, unit)}</i></li>)}</ul></>}
        <h2>What you did</h2>
        <ul className="did">{r.exercises.map((e) => {
          const moves = [...new Set(e.sets.map((s) => s.move))];
          return moves.map((m) => <li key={e.name + m}><b>{m}</b>{m !== e.name && <i>instead of {e.name}</i>}<span>{e.sets.filter((s) => s.move === m).map((s) => setText(s, unit)).join(', ')}</span></li>);
        })}</ul>
        <p className="row"><Link to="/progress">See progress</Link>{!settings.sample && <button type="button" className="line danger" onClick={() => setAsking(true)}>Delete this workout</button>}</p>
        <p className="stamp">{r.focus}, {duration(r.finishedAt - r.startedAt)}</p>
      </div>
      {asking && <Dialog title="Delete this workout?" onClose={() => setAsking(false)}><p>Its {sets} sets will be gone for good.</p><div className="action"><button type="button" className="big danger" onClick={() => { go('/progress'); deleteRecord(r.id); }}>Delete workout</button></div></Dialog>}
    </div>
  );
}
