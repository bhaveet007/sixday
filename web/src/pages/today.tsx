import { useState } from 'react';
import { longDate, weekdayOf } from '../../../core/dates.ts';
import { type Exercise, type Variation, WEEKDAYS, beginnerAdvice, dayTotalSets, isRestDay } from '../../../core/plan.ts';
import { doneSets, plannedSets, startSession } from '../../../core/session.ts';
import { daysDone, trainingDays } from '../../../core/stats.ts';
import { unlockSound, useToday } from '../device.ts';
import { Link, go } from '../router.tsx';
import { setSession, usePlan, useStore } from '../store.ts';
import { Title, VariationPicker, Video, WeekBar, setsText, targetText } from '../ui.tsx';

function Row({ exercise }: { exercise: Exercise }) {
  const [open, setOpen] = useState(false);
  const [variation, setVariation] = useState<Variation>('main');
  const move = exercise.moves[variation];
  return (
    <li>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <span className="num" aria-hidden="true">{exercise.slot}</span>
          <span className="what"><b>{exercise.moves.main.name}</b><span>{exercise.worksOn}</span></span>
          <span className="dose">{exercise.sets > 1 && <>{exercise.sets} × </>}{exercise.target.kind === 'time' ? targetText(exercise.target) : exercise.target.raw}</span>
        </summary>
        {open && (
          <div className="detail">
            <Video key={move.video} move={move} />
            <div>
              <VariationPicker exercise={exercise} value={variation} onChange={setVariation} />
              <dl>
                <dt>Do</dt><dd>{setsText(exercise.sets, exercise.target)}</dd>
                <dt>Between reps</dt><dd>{exercise.pause}</dd>
                <dt>Between sets</dt><dd>{exercise.rest.seconds === null ? 'No rest needed' : `Rest ${exercise.rest.raw}`}</dd>
              </dl>
            </div>
          </div>
        )}
      </details>
    </li>
  );
}

export function Today() {
  const plan = usePlan();
  const { session, records } = useStore();
  const today = useToday();
  const todayIndex = weekdayOf(today);
  const [picked, setPicked] = useState<number | null>(null);
  const [beginner, setBeginner] = useState(false);
  const index = picked ?? todayIndex;
  const day = plan.days[index];
  if (!day) return null;
  const done = daysDone(records, today);
  const advice = beginnerAdvice(plan);
  const doneToday = records.find((r) => r.date === today && r.weekday === index);
  const tomorrow = plan.days[(index + 1) % 7];
  const start = (): void => {
    unlockSound();
    setSession(startSession(day, { id: crypto.randomUUID(), now: Date.now(), beginnerSets: beginner ? advice?.sets ?? null : null }));
    go('/workout');
  };
  return (
    <div className="today" data-day={session ? session.weekday : index}>
      <section className="field hero">
        {session ? (
          <>
            <p className="when">{WEEKDAYS[session.weekday]}, in progress</p>
            <Title focusKey="s">{session.focus}</Title>
            <p className="facts">{doneSets(session)} of {plannedSets(session)} sets logged</p>
            <button type="button" className="big" onClick={() => { unlockSound(); go('/workout'); }}>Carry on</button>
            <p className="under">Finish or discard this one before you start another.</p>
          </>
        ) : isRestDay(day) ? (
          <>
            <p className="when">{WEEKDAYS[index]}{index === todayIndex && ', today'}</p>
            <Title focusKey={String(index)}>{day.focus}</Title>
            <p className="facts">{day.note}</p>
            {tomorrow && <button type="button" className="big quiet" onClick={() => setPicked((index + 1) % 7)}>See {WEEKDAYS[tomorrow.weekday]}: {tomorrow.focus}</button>}
          </>
        ) : (
          <>
            <p className="when">{WEEKDAYS[index]}{index === todayIndex && ', today'}</p>
            <Title focusKey={String(index)}>{day.focus}</Title>
            <p className="facts counts"><span><b>{day.exercises.length}</b> exercises</span> <span><b>{dayTotalSets(day)}</b> sets</span></p>
            <button type="button" className="big" onClick={start}>{doneToday ? 'Do it again' : 'Start workout'}</button>
            {doneToday && <p className="under">Done today. <Link to={`/history/${doneToday.id}`}>See what you logged</Link></p>}
            {advice && !doneToday && (
              <label className="tick"><input type="checkbox" checked={beginner} onChange={(e) => setBeginner(e.target.checked)} /><span>I’m new to this. {advice.text}</span></label>
            )}
          </>
        )}
      </section>
      <div className="main">
        <WeekBar label={`Pick a day. ${done.size} of ${trainingDays(plan).size} done this week`} selected={session ? session.weekday : index} today={todayIndex} done={done} training={trainingDays(plan)} onPick={(d) => setPicked(d)} />
        {session && picked !== null && picked !== session.weekday && <p className="note">Showing {WEEKDAYS[index]}’s exercises below. Your {WEEKDAYS[session.weekday]} workout is still open.</p>}
        {day.exercises.length > 0 ? (
          <><h2 className="sr">{WEEKDAYS[index]}’s exercises</h2><ol className="exercises">{day.exercises.map((e) => <Row key={`${index}-${e.slot}`} exercise={e} />)}</ol></>
        ) : (
          <p className="lead">Nothing to log on a rest day. Meals still count: <Link to="/diet">see {WEEKDAYS[index]}’s meals</Link>.</p>
        )}
        <p className="stamp">{longDate(today)}. {plan.summary}</p>
      </div>
    </div>
  );
}
