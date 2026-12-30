// Turns the workbook into a Plan. Anything the app cannot do without is an error; anything that
// merely disagrees with itself is a warning. Every message names the sheet and the cell.
import { fromSerial, isDay } from './dates.ts';
import { dietTotals } from './diet.ts';
import {
  type DayPlan, type DietDay, type Exercise, type Food, type GuideSection, type Meal, type Move, type Plan,
  WEEKDAYS, dayTotalSets, parseRest, parseTarget, youtubeId,
} from './plan.ts';
import { type Cell, type Sheet, readWorkbook } from './xlsx.ts';

export interface Issue { level: 'error' | 'warning'; sheet: string; cell: string; message: string }

/** One filled week from the Progress tab. Units are always kg and cm. */
export interface SheetWeek {
  week: number;
  date: string | null;
  weight: number | null;
  waist: number | null;
  hips: number | null;
  workouts: number | null;
  hipThrust: number | null;
  sleep: number | null;
  notes: string;
}

export interface ImportResult { plan: Plan | null; issues: Issue[]; weeks: SheetWeek[] }

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const dayIndex = (s: string): number => WEEKDAYS.findIndex((d) => norm(s).startsWith(d.toLowerCase()));

class Reader {
  issues: Issue[] = [];
  error(sheet: string, cell: string, message: string): void { this.issues.push({ level: 'error', sheet, cell, message }); }
  warn(sheet: string, cell: string, message: string): void { this.issues.push({ level: 'warning', sheet, cell, message }); }
}

const byCol = (row: Cell[], col: number): Cell | undefined => row.find((c) => c.col === col);
const rowNo = (row: Cell[]): number => row[0]?.row ?? 0;
const letter = (col: number): string => String.fromCharCode(65 + col);

/** Finds the heading row, so columns may be moved and rows added above. */
function header(sheet: Sheet, needed: string[]): { index: number; cols: Map<string, number[]> } | null {
  for (const [index, row] of sheet.rows.entries()) {
    const cols = new Map<string, number[]>();
    for (const c of row) cols.set(norm(c.text), [...(cols.get(norm(c.text)) ?? []), c.col]);
    if (needed.every((n) => cols.has(n))) return { index, cols };
  }
  return null;
}

function numberIn(r: Reader, sheet: string, row: Cell[], col: number, what: string, max: number): number | null {
  const cell = byCol(row, col);
  const at = `${letter(col)}${rowNo(row)}`;
  if (!cell) { r.error(sheet, at, `${what} is empty.`); return null; }
  const n = cell.num ?? (/^\d+(\.\d+)?$/.test(cell.text) ? Number(cell.text) : NaN);
  if (!Number.isFinite(n) || n < 0 || n > max) { r.error(sheet, at, `${what} should be a number up to ${max}, but is "${cell.text}".`); return null; }
  return n;
}

function readOverview(r: Reader, sheet: Sheet) {
  const name = sheet.name;
  const head = header(sheet, ['day', 'focus']);
  const days = new Map<number, { focus: string; note: string; sets: number | null; exercises: string[]; row: number }>();
  const guide: GuideSection[] = [];
  let warmup: { title: string; video: string } | null = null;
  let cooldown: { title: string; video: string } | null = null;
  let warmText = '';
  if (!head) {
    r.error(name, 'A4', 'No heading row with "Day" and "Focus" was found.');
    return { days, guide, warmup, cooldown, warmText, title: '', summary: '' };
  }
  const col = (n: string): number => head.cols.get(n)?.[0] ?? -1;
  let section: GuideSection | null = null;
  for (const row of sheet.rows.slice(head.index + 1)) {
    const a = byCol(row, 0);
    const b = byCol(row, 1);
    if (!a) continue;
    const day = dayIndex(a.text);
    if (day >= 0 && !section) {
      const list = byCol(row, col('exercises'))?.text ?? '';
      days.set(day, {
        focus: b?.text ?? '', note: list, row: a.row,
        sets: byCol(row, col('total sets'))?.num ?? null,
        exercises: list.split(',').map((x) => x.trim()).filter(Boolean),
      });
      continue;
    }
    if (!b) { section = { title: a.text, items: [] }; guide.push(section); continue; }
    const clipKind = /^warm.?up video/i.test(a.text) ? 'warm' : /^cool.?down video/i.test(a.text) ? 'cool' : null;
    if (clipKind) {
      const video = youtubeId(b.link ?? b.text);
      if (!video) { r.error(name, b.at, `${a.text} has no YouTube link.`); continue; }
      if (clipKind === 'warm') warmup = { title: b.text, video }; else cooldown = { title: b.text, video };
      continue;
    }
    if (/^warm.?up$/i.test(a.text)) warmText = b.text;
    section?.items.push({ label: a.text, text: b.text });
  }
  const top = sheet.rows.slice(0, head.index).map((row) => row[0]?.text ?? '');
  return { days, guide: guide.filter((g) => g.items.length), warmup, cooldown, warmText, title: top[0] ?? '', summary: top[1] ?? '' };
}

/** The message tab repeats the plan as plain text; it is the fallback for links and a cross-check. */
function readMessage(sheet: Sheet | undefined) {
  const found = new Map<string, { at: string; video: string | null; spec: string }>();
  let claim: { at: string; text: string } | null = null;
  const lines = sheet?.rows.map((row) => row[0]).filter((c): c is Cell => c !== undefined) ?? [];
  let day = -1;
  for (const [i, c] of lines.entries()) {
    const heading = /\*([A-Z]+)\b[^*]*\*/.exec(c.text);
    if (heading && dayIndex(heading[1] ?? '') >= 0) day = dayIndex(heading[1] ?? '');
    const m = /^(\d+)\.\s*\*(.+?)\*\s*(.*)$/.exec(c.text);
    if (m) found.set(`${day}:${norm(m[2] ?? '')}`, { at: c.at, video: youtubeId(lines[i + 1]?.text ?? ''), spec: m[3] ?? '' });
    if (/calories.*protein.*a day/i.test(c.text)) claim = { at: c.at, text: c.text.replace(/^_|_$/g, '') };
  }
  return { found, claim };
}

function readWorkouts(r: Reader, sheet: Sheet, message: ReturnType<typeof readMessage>) {
  const name = sheet.name;
  const days = new Map<number, { focus: string; exercises: Exercise[] }>();
  const needed = ['day', 'exercise', 'works on', 'video', 'easier variation', 'harder variation', 'sets', 'reps', 'pause between reps', 'rest between sets'];
  const head = header(sheet, needed);
  if (!head) { r.error(name, 'A3', `The heading row is missing or incomplete. It needs: ${needed.join(', ')}.`); return days; }
  const col = (n: string): number => head.cols.get(n)?.[0] ?? -1;
  let personal = 0;
  for (const row of sheet.rows.slice(head.index + 1)) {
    const dayCell = byCol(row, col('day'));
    const nameCell = byCol(row, col('exercise'));
    if (!dayCell || !nameCell) continue;
    const day = dayIndex(dayCell.text);
    if (day < 0) { r.error(name, dayCell.at, `"${dayCell.text}" is not a day of the week.`); continue; }
    const entry = days.get(day) ?? { focus: '', exercises: [] };
    days.set(day, entry);
    // A row with only a day and a title opens that day.
    if (!byCol(row, col('sets')) && !byCol(row, col('reps')) && !byCol(row, col('video'))) { entry.focus = nameCell.text; continue; }

    const n = rowNo(row);
    const at = (c: string): string => `${letter(col(c))}${n}`;
    const text = (c: string, what: string): string => {
      const v = byCol(row, col(c))?.text ?? '';
      if (!v) r.error(name, at(c), `${what} for ${nameCell.text} is empty.`);
      return v;
    };
    const move = (c: string, title: string | null): Move | null => {
      const cell = byCol(row, col(c));
      const label = title ?? cell?.text ?? '';
      let video = cell ? youtubeId(cell.link ?? cell.text) : null;
      if (!video && c === 'video') {
        video = message.found.get(`${day}:${norm(nameCell.text)}`)?.video ?? null;
        if (video) r.warn(name, at(c), `${label} has no link here; the one in the message tab was used.`);
      }
      if (!label) { r.error(name, at(c), `The ${c} for ${nameCell.text} is empty.`); return null; }
      if (!video) { r.error(name, at(c), `${label} has no working YouTube link.`); return null; }
      return { name: label, video };
    };
    const main = move('video', nameCell.text);
    const easier = move('easier variation', null);
    const harder = move('harder variation', null);
    const sets = numberIn(r, name, row, col('sets'), `Sets for ${nameCell.text}`, 20);
    if (sets !== null && (sets < 1 || !Number.isInteger(sets))) r.error(name, at('sets'), `Sets for ${nameCell.text} should be a whole number from 1.`);
    const repsCell = byCol(row, col('reps'));
    const target = repsCell ? parseTarget(repsCell.text) : null;
    if (!target) {
      r.error(name, at('reps'), repsCell?.num && repsCell.num > 1000
        ? `Reps for ${nameCell.text} was turned into a date by the spreadsheet. Format the column as plain text and type it again.`
        : `Reps for ${nameCell.text} is "${repsCell?.text ?? ''}". Use a form like 10-12, 10 each leg, 30-45 sec or 20 min.`);
    }
    const restCell = byCol(row, col('rest between sets'));
    const rest = restCell ? parseRest(restCell.text) : null;
    if (!rest) r.error(name, at('rest between sets'), `Rest for ${nameCell.text} is "${restCell?.text ?? ''}". Use a form like 90 sec, 2 min or Not needed.`);
    const worksOn = text('works on', 'Works on');
    const pause = text('pause between reps', 'Pause between reps');
    if (['weight used', 'done', 'notes'].some((c) => byCol(row, col(c)))) personal++;
    if (!main || !easier || !harder || !sets || !target || !rest) continue;
    entry.exercises.push({ slot: entry.exercises.length + 1, moves: { main, easier, harder }, worksOn, sets, target, pause, rest });

    const said = message.found.get(`${day}:${norm(main.name)}`);
    if (said) {
      if (said.video && said.video !== main.video) r.warn(name, at('video'), `${main.name} links to a different video from the message tab (${said.at}).`);
      const spec = `${sets} x ${target.raw}${rest.seconds === null ? '' : ` (rest ${rest.raw})`}`;
      if (norm(said.spec) !== norm(spec)) r.warn(name, at('reps'), `${main.name} is ${spec} here but "${said.spec}" in the message tab (${said.at}).`);
    } else if (message.found.size) r.warn(name, nameCell.at, `${main.name} is missing from the message tab for ${WEEKDAYS[day]}.`);
  }
  if (personal) r.warn(name, `L${(sheet.rows[head.index]?.[0]?.row ?? 3) + 1}`, `${personal} rows have your own weights, ticks or notes. These have no date, so they are not imported.`);
  return days;
}

function readDiet(r: Reader, sheet: Sheet) {
  const name = sheet.name;
  const days = new Map<number, Meal[]>();
  const notes: string[] = [];
  const head = header(sheet, ['day', 'meal', 'eggetarian', 'vegetarian', 'calories', 'protein g']);
  const kcalCols = head?.cols.get('calories') ?? [];
  const protCols = head?.cols.get('protein g') ?? [];
  const eggCol = head?.cols.get('eggetarian')?.[0] ?? -1;
  const vegCol = head?.cols.get('vegetarian')?.[0] ?? -1;
  if (!head || kcalCols.length !== 2 || protCols.length !== 2) {
    r.error(name, 'A3', 'The heading row should have Day, Meal, Eggetarian, Calories, Protein (g), Vegetarian, Calories, Protein (g).');
    return { days, notes };
  }
  // Each diet's numbers are the first calories and protein columns to its right.
  const after = (list: number[], c: number): number => list.filter((x) => x > c).sort((a, b) => a - b)[0] ?? -1;
  const cols = {
    egg: { food: eggCol, kcal: after(kcalCols, eggCol), protein: after(protCols, eggCol) },
    veg: { food: vegCol, kcal: after(kcalCols, vegCol), protein: after(protCols, vegCol) },
  };
  const totalled = new Set<number>();
  for (const row of sheet.rows.slice(head.index + 1)) {
    const a = byCol(row, 0);
    const mealCell = byCol(row, 1);
    if (!a) continue;
    if (!mealCell) { notes.push(a.text); continue; }
    const day = dayIndex(a.text);
    if (day < 0) { r.error(name, a.at, `"${a.text}" is not a day of the week.`); continue; }
    const meals = days.get(day) ?? [];
    days.set(day, meals);
    if (/^day total/i.test(mealCell.text)) {
      totalled.add(day);
      for (const kind of ['egg', 'veg'] as const) {
        const sum = dietTotals(meals, kind);
        for (const unit of ['kcal', 'protein'] as const) {
          const cell = byCol(row, cols[kind][unit]);
          const said = cell?.num ?? null;
          const label = `${WEEKDAYS[day]} ${kind === 'egg' ? 'eggetarian' : 'vegetarian'} ${unit === 'kcal' ? 'calories' : 'protein'}`;
          const at = `${letter(cols[kind][unit])}${a.row}`;
          if (said === null) r.warn(name, at, `${label} has no day total to check against. The meals add up to ${sum[unit]}.`);
          else if (Math.abs(said - sum[unit]) > 0.01) r.warn(name, at, `${label} says ${said} but the meals add up to ${sum[unit]}. The app shows ${sum[unit]}.`);
        }
      }
      continue;
    }
    const food = (kind: 'egg' | 'veg'): Food | null => {
      const text = byCol(row, cols[kind].food)?.text;
      if (!text) r.error(name, `${letter(cols[kind].food)}${a.row}`, `${mealCell.text} on ${WEEKDAYS[day]} has no ${kind === 'egg' ? 'eggetarian' : 'vegetarian'} food.`);
      const kcal = numberIn(r, name, row, cols[kind].kcal, `Calories for ${mealCell.text}`, 5000);
      const protein = numberIn(r, name, row, cols[kind].protein, `Protein for ${mealCell.text}`, 500);
      return text && kcal !== null && protein !== null ? { text, kcal, protein } : null;
    };
    const egg = food('egg');
    const veg = food('veg');
    if (meals.some((m) => m.name === mealCell.text)) r.error(name, mealCell.at, `${mealCell.text} appears twice on ${WEEKDAYS[day]}.`);
    else if (egg && veg) meals.push({ name: mealCell.text, egg, veg });
  }
  for (const day of days.keys()) if (!totalled.has(day)) r.warn(name, 'B1', `${WEEKDAYS[day]} has no "Day total" row to check against.`);
  return { days, notes };
}

function readProgress(r: Reader, sheet: Sheet | undefined): { weeks: number; filled: SheetWeek[] } {
  if (!sheet) { r.warn('Progress', 'A1', 'There is no Progress tab. The app will offer 16 weeks.'); return { weeks: 16, filled: [] }; }
  const head = header(sheet, ['week', 'date']);
  if (!head) { r.warn(sheet.name, 'A3', 'The Progress heading row was not found. The app will offer 16 weeks.'); return { weeks: 16, filled: [] }; }
  const find = (p: RegExp): number => { for (const [k, v] of head.cols) if (p.test(k)) return v[0] ?? -1; return -1; };
  const cols = {
    weight: find(/^weight/), waist: find(/^waist/), hips: find(/^hips/), workouts: find(/^workouts/),
    hipThrust: find(/^hip thrust/), sleep: find(/^sleep/),
  };
  const max = { weight: 500, waist: 300, hips: 300, workouts: 7, hipThrust: 600, sleep: 24 };
  let weeks = 0;
  const filled: SheetWeek[] = [];
  for (const row of sheet.rows.slice(head.index + 1)) {
    const week = byCol(row, 0)?.num;
    if (!week || !Number.isInteger(week) || week < 1 || week > 200) continue;
    weeks = Math.max(weeks, week);
    if (row.length < 2) continue;
    const num = (k: keyof typeof cols): number | null => {
      const c = byCol(row, cols[k]);
      if (!c) return null;
      const n = c.num ?? Number(c.text.replace(/[^\d.]/g, '') || NaN);
      if (Number.isFinite(n) && n >= 0 && n <= max[k]) return n;
      r.warn(sheet.name, c.at, `"${c.text}" was left out: it should be a number up to ${max[k]}.`);
      return null;
    };
    const dc = byCol(row, find(/^date/));
    let date: string | null = null;
    if (dc) {
      if (dc.num && dc.num > 20000 && dc.num < 80000) date = fromSerial(dc.num);
      else if (isDay(dc.text)) date = dc.text;
      else r.warn(sheet.name, dc.at, `The date "${dc.text}" was not understood. Use a real date cell or 2026-01-31.`);
    }
    filled.push({
      week, date, weight: num('weight'), waist: num('waist'), hips: num('hips'), workouts: num('workouts'),
      hipThrust: num('hipThrust'), sleep: num('sleep'), notes: byCol(row, find(/^notes/))?.text ?? '',
    });
  }
  return { weeks: weeks || 16, filled };
}

/** The message tab quotes a daily range; compare it with the average the Diet tab gives. */
function checkClaim(r: Reader, sheet: string, claim: { at: string; text: string } | null, days: DietDay[]): void {
  const m = claim && /(\d+)-(\d+) calories.*?(\d+)-(\d+) ?g protein/i.exec(claim.text);
  if (!claim || !m || !days.length) return;
  const [kLow, kHigh, pLow, pHigh] = m.slice(1).map(Number) as [number, number, number, number];
  for (const kind of ['egg', 'veg'] as const) {
    const all = days.map((d) => dietTotals(d.meals, kind));
    const kcal = Math.round(all.reduce((n, t) => n + t.kcal, 0) / all.length);
    const protein = Math.round(all.reduce((n, t) => n + t.protein, 0) / all.length);
    const who = kind === 'egg' ? 'eggetarian' : 'vegetarian';
    if (kcal < kLow || kcal > kHigh) r.warn(sheet, claim.at, `The message says ${kLow}-${kHigh} calories a day, but the ${who} week averages ${kcal}.`);
    if (protein < pLow || protein > pHigh) r.warn(sheet, claim.at, `The message says ${pLow}-${pHigh} g protein a day, but the ${who} week averages ${protein} g.`);
  }
}

export function importSheets(sheets: Sheet[]): ImportResult {
  const r = new Reader();
  const tab = (n: string): Sheet | undefined => sheets.find((s) => norm(s.name).startsWith(n));
  const overview = tab('overview');
  const workout = tab('workout');
  const diet = tab('diet');
  for (const [n, s] of [['Overview', overview], ['Workout', workout], ['Diet', diet]] as const) {
    if (!s) r.error(n, 'A1', `The workbook has no "${n}" tab. Its tabs are: ${sheets.map((x) => x.name).join(', ') || 'none'}.`);
  }
  if (!overview || !workout || !diet) return { plan: null, issues: r.issues, weeks: [] };

  const o = readOverview(r, overview);
  const messageTab = tab('whatsapp') ?? tab('message');
  const message = readMessage(messageTab);
  const w = readWorkouts(r, workout, message);
  const d = readDiet(r, diet);
  const p = readProgress(r, tab('progress'));

  if (!o.warmup) r.error(overview.name, 'A15', 'The warm-up video row is missing.');
  if (!o.cooldown) r.error(overview.name, 'A16', 'The cool-down video row is missing.');
  const days: DayPlan[] = WEEKDAYS.map((dayName, weekday) => {
    const line = o.days.get(weekday);
    const work = w.get(weekday);
    const day: DayPlan = { weekday, focus: work?.focus || line?.focus || '', note: '', exercises: work?.exercises ?? [] };
    if (!line) { r.error(overview.name, 'A4', `${dayName} is missing from the list of days.`); return day; }
    if (!day.exercises.length) {
      day.note = line.note;
      if (line.sets) r.error(workout.name, 'A1', `${dayName} should have ${line.sets} sets but no exercises were read.`);
      return day;
    }
    if (line.focus && work?.focus && line.focus !== work.focus) r.warn(overview.name, `B${line.row}`, `${dayName} is "${line.focus}" here but "${work.focus}" in the Workout tab.`);
    if (line.sets !== null && line.sets !== dayTotalSets(day)) r.warn(overview.name, `D${line.row}`, `${dayName} says ${line.sets} sets but the Workout tab adds up to ${dayTotalSets(day)}.`);
    const names = day.exercises.map((e) => norm(e.moves.main.name));
    if (line.exercises.map(norm).join('|') !== names.join('|')) r.warn(overview.name, `C${line.row}`, `${dayName} lists different exercises from the Workout tab.`);
    return day;
  });
  if (days.every((x) => !x.exercises.length)) r.error(workout.name, 'A4', 'No exercises were found.');
  const dietDays: DietDay[] = WEEKDAYS.map((dayName, weekday) => {
    const meals = d.days.get(weekday) ?? [];
    if (!meals.length) r.error(diet.name, 'A4', `${dayName} has no meals.`);
    return { weekday, meals };
  });
  checkClaim(r, messageTab?.name ?? '', message.claim, dietDays);

  if (r.issues.some((i) => i.level === 'error') || !o.warmup || !o.cooldown) return { plan: null, issues: r.issues, weeks: [] };
  return {
    plan: {
      schema: 1, title: o.title, summary: o.summary, days,
      warmup: { ...o.warmup, text: o.warmText }, cooldown: o.cooldown,
      guide: o.guide, diet: { days: dietDays, notes: d.notes }, progressWeeks: p.weeks,
    },
    issues: r.issues,
    weeks: p.filled,
  };
}

export const importWorkbook = (bytes: Uint8Array): ImportResult => importSheets(readWorkbook(bytes));
