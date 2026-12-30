import { safetyItems } from '../../../core/plan.ts';
import { usePlan } from '../store.ts';
import { Title, Video } from '../ui.tsx';

export function Guide() {
  const plan = usePlan();
  const safety = safetyItems(plan);
  return (
    <div className="page guidepage">
      <Title>Guide</Title>
      <p className="lead">{plan.summary}</p>
      <section className="danger-note" aria-label="Safety"><dl className="guide">{safety.map((i) => <div key={i.label}><dt>{i.label}</dt><dd>{i.text}</dd></div>)}</dl></section>
      {plan.guide.map((s) => ({ ...s, items: s.items.filter((i) => !safety.includes(i)) })).filter((s) => s.items.length).map((s) => (
        <section key={s.title}><h2>{s.title}</h2><dl className="guide">{s.items.map((i) => <div key={i.label}><dt>{i.label}</dt><dd>{i.text}</dd></div>)}</dl>
          {s.items.some((i) => /^warm/i.test(i.label)) && <div className="pair">
            <div><h3>Warm-up</h3><Video move={{ name: plan.warmup.title, video: plan.warmup.video }} /></div>
            <div><h3>Cool-down</h3><Video move={{ name: plan.cooldown.title, video: plan.cooldown.video }} /></div>
          </div>}
        </section>
      ))}
    </div>
  );
}
