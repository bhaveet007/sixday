import { useState } from 'react';
import { addDays, longDate, mondayOf, weekdayOf } from '../../../core/dates.ts';
import { type MealDay, eatenTotals, toggleMeal } from '../../../core/diet.ts';
import { WEEKDAYS } from '../../../core/plan.ts';
import { useToday } from '../device.ts';
import { saveMeals, saveSettings, usePlan, useStore } from '../store.ts';
import { Choice, Title } from '../ui.tsx';

const n = (x: number): string => x.toLocaleString('en');

function Gauge({ label, unit, eaten, planned }: { label: string; unit: string; eaten: number; planned: number }) {
  return (
    <div className="gauge">
      <p><b>{n(eaten)}</b> <span>of {n(planned)} {unit}</span></p>
      <div className="track" aria-hidden="true"><i style={{ transform: `scaleX(${planned ? Math.min(1, eaten / planned) : 0})` }} /></div>
      <p className="label">{label}</p>
    </div>
  );
}

export function Diet() {
  const plan = usePlan();
  const { settings, meals } = useStore();
  const today = useToday();
  const [index, setIndex] = useState(() => weekdayOf(today));
  const date = addDays(mondayOf(today), index);
  const day = plan.diet.days[index];
  const saved = meals.find((m) => m.date === date) ?? null;
  // A day keeps the diet it was ticked under, so changing your mind later does not rewrite it.
  const diet = saved?.eaten.length ? saved.diet : settings.diet;
  if (!day) return null;
  const { eaten, planned } = eatenTotals(day, saved, diet);
  const future = date > today;
  const base: MealDay = saved ?? { date, diet, eaten: [] };
  return (
    <div className="diet" data-day={index}>
      <section className="field hero">
        <p className="when">{longDate(date)}{date === today && ', today'}</p>
        <Title>{WEEKDAYS[index]} meals</Title>
        <div className="gauges">
          <Gauge label="Calories eaten" unit="kcal" eaten={eaten.kcal} planned={planned.kcal} />
          <Gauge label="Protein eaten" unit="g" eaten={eaten.protein} planned={planned.protein} />
        </div>
        <Choice label="Diet" value={diet} options={[['egg', 'Eggetarian'], ['veg', 'Vegetarian']]}
          onChange={(v) => { saveSettings({ diet: v }); if (saved) saveMeals({ ...saved, diet: v }); }} />
      </section>
      <div className="main">
        <div className="days" role="group" aria-label="Pick a day of this week">
          {WEEKDAYS.map((name, d) => <button key={name} type="button" aria-pressed={d === index} onClick={() => setIndex(d)}><span aria-hidden="true">{name.slice(0, 3)}</span><span className="sr">{name}</span></button>)}
        </div>
        <ul className="meals">
          {day.meals.map((m) => (
            <li key={m.name}><label>
              <input type="checkbox" checked={!!saved?.eaten.includes(m.name)} disabled={future} onChange={() => saveMeals({ ...toggleMeal(base, m.name), diet })} />
              <span className="meal"><b>{m.name}</b><span>{m[diet].text}</span></span>
              <span className="macro"><b>{n(m[diet].kcal)}</b> kcal<br />{m[diet].protein} g protein</span>
            </label></li>
          ))}
        </ul>
        {future && <p className="note">You can tick these once {WEEKDAYS[index]} comes.</p>}
        <h2>Notes from the plan</h2>
        <ul className="notes">{plan.diet.notes.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
    </div>
  );
}
