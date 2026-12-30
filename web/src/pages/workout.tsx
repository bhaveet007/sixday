import { type FormEvent, useEffect, useState } from 'react';
import { shortDate } from '../../../core/dates.ts';
import { guideItem, safetyItems } from '../../../core/plan.ts';
import { type Session, type SessionItem, type SetValues, currentItem, doneSets, isComplete, nextIndex, plannedSets } from '../../../core/session.ts';
import { lastTime, reachedTop } from '../../../core/stats.ts';
import { clock, duration, elapsedMs, remainingMs, spoken } from '../../../core/timer.ts';
import { type Unit, fromKg, stepWeight, toKg } from '../../../core/units.ts';
import { signal, unlockSound, useNow, useWakeLock } from '../device.ts';
import { go } from '../router.tsx';
import { currentPlan, dispatch, finishSession, setSession, useStore } from '../store.ts';
import { Dialog, Title, VariationPicker, Video, plural, setText, setsText, targetParts, targetText } from '../ui.tsx';

const toNumber = (s: string): number | null => { const n = Number(s.trim().replace(',', '.')); return s.trim() === '' || !Number.isFinite(n) ? null : n; };

function Stepper({ label, unit, value, onChange, onStep, placeholder }: { label: string; unit: string; value: string; onChange: (v: string) => void; onStep: (dir: 1 | -1) => void; placeholder?: string }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onStep(-1)} aria-label={`Less ${label.toLowerCase()}`}>−</button>
      <label><input inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.currentTarget.select()} /><span>{label}{unit && <> <i>{unit}</i></>}</span></label>
      <button type="button" onClick={() => onStep(1)} aria-label={`More ${label.toLowerCase()}`}>+</button>
    </div>
  );
}

/** Weight and reps for one set. Used both for logging and for putting a logged set right. */
function SetForm({ unit, time, start, submit, onSubmit, children }: { unit: Unit; time: boolean; start: SetValues; submit: string; onSubmit: (v: SetValues) => void; children?: React.ReactNode }) {
  const startWeight = start.kg === null ? '' : String(fromKg(start.kg, unit));
  const [weight, setWeight] = useState(startWeight);
  const [amount, setAmount] = useState(String((time ? start.seconds : start.reps) ?? ''));
  const [problem, setProblem] = useState('');
  const send = (e: FormEvent): void => {
    e.preventDefault();
    const w = toNumber(weight);
    const a = toNumber(amount);
    if (a === null || a < 1 || a > (time ? 36_000 : 1000) || !Number.isInteger(a)) return setProblem(time ? 'Enter the seconds as a whole number.' : 'Enter the reps you did, as a whole number.');
    if ((weight.trim() !== '' && w === null) || (w !== null && (w < 0 || w > 1000))) return setProblem('Enter the weight as a number, or leave it empty.');
    // An untouched weight keeps its exact value instead of being rounded by the unit switch.
    onSubmit({ kg: weight === startWeight ? start.kg : w ? toKg(w, unit) : null, reps: time ? null : a, seconds: time ? a : null });
  };
  const nudge = time ? 5 : 1;
  return (
    <form className="setform" onSubmit={send} noValidate>
      <div className="steppers">
        <Stepper label="Weight" unit={unit} value={weight} placeholder="None" onChange={setWeight} onStep={(d) => { const n = stepWeight(toNumber(weight), d, unit); setWeight(n === null ? '' : String(n)); }} />
        <Stepper label={time ? 'Time' : 'Reps'} unit={time ? 'sec' : ''} value={amount} onChange={setAmount} onStep={(d) => setAmount(String(Math.max(1, (toNumber(amount) ?? 0) + d * nudge)))} />
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="action">{children}<button type="submit" className="big">{submit}</button></div>
    </form>
  );
}

function Logged({ item, index, unit }: { item: SessionItem; index: number; unit: Unit }) {
  const [editing, setEditing] = useState<number | null>(null);
  const log = editing === null ? undefined : item.logs[editing];
  if (!item.logs.length) return null;
  return (
    <>
      <ol className="logged" aria-label="Sets logged">
        {item.logs.map((l, i) => <li key={l.at + i}><button type="button" onClick={() => setEditing(i)}><small>Set {i + 1}<span className="sr">: </span></small>{setText(l, unit)}<span className="sr">. Change it</span></button></li>)}
      </ol>
      {log && editing !== null && (
        <Dialog title={`Change set ${editing + 1}`} onClose={() => setEditing(null)}>
          <SetForm unit={unit} time={log.seconds !== null} start={log} submit="Save set" onSubmit={(values) => { dispatch({ type: 'edit', item: index, set: editing, values }); setEditing(null); }}>
            <button type="button" className="line" onClick={() => { dispatch({ type: 'remove', item: index, set: editing }); setEditing(null); }}>Delete set</button>
          </SetForm>
        </Dialog>
      )}
    </>
  );
}

function Hold({ s, item }: { s: Session; item: SessionItem }) {
  const [byHand, setByHand] = useState(false);
  const { settings } = useStore();
  const running = s.hold.startedAt !== null;
  const now = useNow(running, 100);
  const ms = elapsedMs(s.hold, now);
  const { target } = item.exercise;
  const timed = target.kind === 'time';
  // One long time counts down to zero. A range counts up, so both ends of it can be seen going by.
  const down = timed && target.low === target.high && target.low >= 60;
  const marks = timed ? [...new Set([target.low, target.high])] : [];
  const passed = marks.filter((m) => ms >= m * 1000).length;
  const [heard, setHeard] = useState(passed);
  useEffect(() => { if (passed > heard && running) signal(passed === marks.length); if (passed !== heard) setHeard(passed); }, [passed, heard, running, marks.length]);
  const log = (seconds: number): void => { unlockSound(); dispatch({ type: 'log', values: { kg: null, reps: null, seconds }, now: Date.now() }); };
  const seconds = Math.floor(ms / 1000);
  if (byHand) {
    return <SetForm unit={settings.unit} time start={{ kg: null, reps: null, seconds: timed ? target.low : 30 }} submit={`Log set ${item.logs.length + 1}`} onSubmit={(values) => dispatch({ type: 'log', values, now: Date.now() })}>
      <button type="button" className="line" onClick={() => setByHand(false)}>Use the timer</button>
    </SetForm>;
  }
  return (
    <div className="hold">
      <p className="clock" role="timer" aria-label={down ? 'Time left' : 'Time held'}>{clock(down ? Math.max(0, target.high * 1000 - ms) : ms, down ? 'up' : 'down')}</p>
      <p className="mark">{!timed ? 'Counting up' : passed === marks.length ? 'Target reached' : passed ? `${spoken(target.low)} reached. Go on to ${spoken(target.high)} if you can` : ms ? `Aim for ${targetText(target)}` : 'Press start when you are in position'}</p>
      <div className="action">
        {running ? <button type="button" className="line" onClick={() => dispatch({ type: 'holdPause', now: Date.now() })}>Pause</button>
          : ms > 0 ? <button type="button" className="line" onClick={() => dispatch({ type: 'holdStart', now: Date.now() })}>Resume</button>
            : <button type="button" className="line" onClick={() => setByHand(true)}>Type it in</button>}
        {ms > 0 ? <button type="button" className="big" disabled={seconds < 1} onClick={() => log(seconds)}>Stop and log</button>
          : <button type="button" className="big" onClick={() => { unlockSound(); dispatch({ type: 'holdStart', now: Date.now() }); }}>Start timer</button>}
      </div>
    </div>
  );
}

function Work({ s, item }: { s: Session; item: SessionItem }) {
  const { records, settings } = useStore();
  const now = useNow(s.restEndedAt !== null, 1000);
  const { exercise } = item;
  const move = exercise.moves[item.variation];
  const parts = targetParts(exercise.target);
  const last = lastTime(records, move.name);
  const n = item.logs.length;
  const previous = item.logs.filter((l) => l.variation === item.variation).at(-1) ?? last?.sets[n] ?? last?.sets.at(-1);
  const advice = guideItem(currentPlan(), /^choosing weight/i);
  const ago = s.restEndedAt === null ? null : now - s.restEndedAt;
  return (
    <>
      <div className="target">
        <p className="figure">{parts.figure}<span>{parts.words}</span></p>
        <p className="setno">Set {n + 1} <span>of {item.sets}</span></p>
      </div>
      <p className="pause">{exercise.pause}</p>
      {ago !== null && <p className="restover">Rest is over{ago > 5000 && `, ${spoken(Math.floor(ago / 1000))} ago`}. Go.</p>}
      <p className="last">{last ? <>Last time, {shortDate(last.date)}: <b>{last.sets.map((x) => setText(x, settings.unit)).join(', ')}</b></> : 'First time logging this one.'}</p>
      {last && advice && n === 0 && reachedTop(last.sets, exercise.target, exercise.sets) && <p className="last">You reached {exercise.target.high} in every set. From the plan: “{advice.text}”</p>}
      {item.measure === 'time' ? <Hold key={`${s.index}-${n}-${item.variation}`} s={s} item={item} /> : (
        <SetForm key={`${s.index}-${n}-${item.variation}`} unit={settings.unit} time={false} submit={`Log set ${n + 1}`}
          start={{ kg: previous?.kg ?? null, reps: previous?.reps ?? (exercise.target.kind === 'reps' ? exercise.target.low : null), seconds: null }}
          onSubmit={(values) => { unlockSound(); dispatch({ type: 'log', values, now: Date.now() }); }} />
      )}
      <Logged item={item} index={s.index} unit={settings.unit} />
    </>
  );
}

function Rest({ s, item }: { s: Session; item: SessionItem }) {
  const now = useNow(true);
  const { settings } = useStore();
  const rest = s.rest;
  useEffect(() => {
    if (!rest || now < rest.endsAt) return;
    // After a long sleep the rest ended long ago, so there is nothing to call out.
    if (now - rest.endsAt < 5000) signal();
    dispatch({ type: 'tick', now });
  }, [now, rest]);
  if (!rest) return null;
  const left = remainingMs(rest, now);
  const n = item.logs.length;
  return (
    <div className="resting">
      <p className={`clock${left > 599_000 ? ' long' : ''}`} role="timer" aria-label="Rest left">{clock(left, 'up')}</p>
      <div className="drain" aria-hidden="true"><i style={{ transform: `scaleX(${left / (rest.total * 1000)})` }} /></div>
      <p className="upnext">Next: set {n + 1} of {item.sets}, {targetText(item.exercise.target)}</p>
      <div className="action">
        <button type="button" className="line" onClick={() => dispatch({ type: 'addRest', seconds: 15, now: Date.now() })}>+15 sec</button>
        <button type="button" className="big" onClick={() => dispatch({ type: 'skipRest' })}>Start set {n + 1} now</button>
      </div>
      <Logged item={item} index={s.index} unit={settings.unit} />
    </div>
  );
}

function Between({ s, item }: { s: Session; item: SessionItem }) {
  const { settings } = useStore();
  const n = nextIndex(s);
  const next = n === null ? null : s.items[n];
  return (
    <div className="between">
      <Logged item={item} index={s.index} unit={settings.unit} />
      {next ? <p className="upnext">Next: <b>{next.exercise.moves[next.variation].name}</b>, {setsText(next.sets, next.exercise.target)}</p> : <p className="upnext">That was the last exercise.</p>}
      <div className="action">
        <button type="button" className="line" onClick={() => dispatch({ type: 'extraSet' })}>Extra set</button>
        <button type="button" className="big" onClick={() => dispatch({ type: 'next' })}>{next ? 'Next exercise' : 'Go to cool-down'}</button>
      </div>
    </div>
  );
}

function Safety({ onClose }: { onClose: () => void }) {
  const plan = currentPlan();
  return (
    <Dialog title="Safety and how to" onClose={onClose}>
      <dl className="guide">{safetyItems(plan).map((i) => <div key={i.label} className="warn"><dt>{i.label}</dt><dd>{i.text}</dd></div>)}
        {plan.guide.flatMap((g) => g.items).filter((i) => !safetyItems(plan).includes(i)).map((i) => <div key={i.label}><dt>{i.label}</dt><dd>{i.text}</dd></div>)}</dl>
    </Dialog>
  );
}

export function Workout() {
  const { session: s, settings } = useStore();
  const [panel, setPanel] = useState<'safety' | 'leave' | 'swap' | null>(null);
  useWakeLock(settings.awake && !!s);
  const now = useNow(!!s, 10_000);
  useEffect(() => { if (!s) go('/', true); }, [s]);
  const place = s && `${s.phase}${s.index}`;
  useEffect(() => { scrollTo(0, 0); }, [place]);
  if (!s) return null;
  const plan = currentPlan();
  const item = currentItem(s);
  const move = item.exercise.moves[item.variation];
  const stop = safetyItems(plan)[0];
  const inExercise = s.phase === 'work' || s.phase === 'rest' || s.phase === 'between';
  const undone = s.items.flatMap((i, n) => (isComplete(i) ? [] : [{ n, i }]));
  const nothing = doneSets(s) === 0;
  const finish = (): void => {
    const r = finishSession(Date.now());
    if (r) go(`/history/${r.id}?done`, true); else setPanel('leave');
  };
  const announce = s.phase === 'rest' ? `Set ${item.logs.length} logged. Rest ${item.exercise.rest.raw}.` : s.restEndedAt !== null ? `Rest is over. Set ${item.logs.length + 1}.` : '';
  return (
    <div className={`workout phase-${s.phase}`} data-day={s.weekday}>
      <header className="wbar">
        <button type="button" className="plain" onClick={() => setPanel('leave')}>Leave</button>
        <p>{s.focus}<span>{duration(Math.max(0, now - s.startedAt))}</span></p>
        <button type="button" className="plain" onClick={() => setPanel('safety')}>Safety</button>
      </header>
      <nav className="steps" aria-label="Exercises in this workout">
        {s.items.map((i, n) => (
          <button key={n} type="button" aria-current={inExercise && n === s.index ? 'step' : undefined} onClick={() => dispatch({ type: 'goTo', index: n })}
            aria-label={`${n + 1}. ${i.exercise.moves[i.variation].name}, ${i.logs.length} of ${i.sets} sets${i.skipped ? ', skipped' : ''}`}>
            <span className="pips" aria-hidden="true">{Array.from({ length: i.sets }, (_, k) => <i key={k} className={k < i.logs.length ? 'on' : ''} />)}</span><b aria-hidden="true">{n + 1}</b>
          </button>
        ))}
      </nav>
      <main id="main">
        <p className="sr" aria-live="assertive">{announce}</p>
        {s.phase === 'warmup' && (
          <div className="stage">
            <Video move={{ name: plan.warmup.title, video: plan.warmup.video }} />
            <div className="panel">
              <Title focusKey="warmup">Warm up</Title>
              <p className="lead">{plan.warmup.text}</p>
              {stop && <p className="warnline"><b>{stop.label}:</b> {stop.text}</p>}
              <div className="action"><button type="button" className="big" onClick={() => { unlockSound(); dispatch({ type: 'begin' }); }}>Start first exercise</button></div>
            </div>
          </div>
        )}
        {inExercise && (
          <div className="stage">
            <Video key={move.video} move={move} compact />
            <div className={`panel ${s.phase === 'rest' ? 'field' : ''}`}>
              <div className="head">
                <Title focusKey={`${s.index}-${s.phase}`}>{s.phase === 'rest' ? 'Rest' : move.name}{s.phase === 'between' && <span className="sr">, done</span>}</Title>
                <p>{s.phase === 'rest' ? move.name : s.phase === 'between' ? `Done, ${plural(item.logs.length, 'set')}` : item.variation === 'main' ? item.exercise.worksOn : `${item.variation === 'easier' ? 'Easier' : 'Harder'} than ${item.exercise.moves.main.name}`}</p>
              </div>
              {s.phase === 'work' && <Work s={s} item={item} />}
              {s.phase === 'rest' && <Rest s={s} item={item} />}
              {s.phase === 'between' && <Between s={s} item={item} />}
              {s.phase !== 'between' && <p className="extras"><button type="button" onClick={() => setPanel('swap')}>Easier or harder</button><button type="button" onClick={() => dispatch({ type: 'skipExercise' })}>Skip exercise</button></p>}
            </div>
          </div>
        )}
        {s.phase === 'cooldown' && (
          <div className="stage">
            <Video move={{ name: plan.cooldown.title, video: plan.cooldown.video }} />
            <div className="panel">
              <Title focusKey="cooldown">Cool down</Title>
              <p className="lead">{doneSets(s)} of {plannedSets(s)} sets logged. Stretch along with the video, then finish.</p>
              {undone.length > 0 && <div className="undone"><p>Not finished:</p><ul>{undone.map(({ n, i }) => <li key={n}><button type="button" className="line" onClick={() => dispatch({ type: 'goTo', index: n })}>{i.exercise.moves[i.variation].name}, {i.logs.length} of {i.sets}</button></li>)}</ul></div>}
              <div className="action"><button type="button" className="big" onClick={finish}>Finish workout</button></div>
            </div>
          </div>
        )}
      </main>
      {panel === 'safety' && <Safety onClose={() => setPanel(null)} />}
      {panel === 'swap' && (
        <Dialog title="Easier or harder" onClose={() => setPanel(null)}>
          <VariationPicker exercise={item.exercise} value={item.variation} measure={item.measure} onChange={(variation) => dispatch({ type: 'swap', variation })} onMeasure={(measure) => dispatch({ type: 'measure', measure })} />
          <button type="button" className="big" onClick={() => setPanel(null)}>Use {move.name}</button>
        </Dialog>
      )}
      {panel === 'leave' && (
        <Dialog title={nothing ? 'Nothing logged yet' : 'Leave the workout?'} onClose={() => setPanel(null)}>
          <div className="stack">
            <button type="button" className="big" onClick={() => go('/')}>Keep it open for later</button>
            {!nothing && s.phase !== 'cooldown' && <button type="button" className="line" onClick={() => { setPanel(null); dispatch({ type: 'coolDown' }); }}>Skip to cool-down</button>}
            {!nothing && <button type="button" className="line" onClick={finish}>Finish now and save {plural(doneSets(s), 'set')}</button>}
            <button type="button" className="line danger" onClick={() => setSession(null)}>{nothing ? 'Discard it' : `Discard it and lose ${plural(doneSets(s), 'set')}`}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
