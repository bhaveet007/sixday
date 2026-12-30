import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { type Plan, WEEKDAYS, dayTotalSets } from '../core/plan.ts';
import { dietTotals } from '../core/diet.ts';

export const plan = JSON.parse(readFileSync(join(import.meta.dirname, '../web/src/plan.json'), 'utf8')) as Plan;

export type Val = string | number | null | { text: string; link: string; via?: 'formula' | 'relation' };
export type Book = Record<string, Val[][]>;
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Writes a real .xlsx, with shared strings as Google Sheets does or inline text as other tools do. */
export function workbook(book: Book, style: 'inline' | 'shared' = 'inline'): Uint8Array {
  const shared: string[] = [];
  const files: Record<string, Uint8Array> = {};
  const names = Object.keys(book);
  names.forEach((name, n) => {
    const links: [string, string][] = [];
    const rows = (book[name] ?? []).map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
      const at = `${String.fromCharCode(65 + c)}${r + 1}`;
      if (v === null) return `<c r="${at}" s="1"/>`;
      if (typeof v === 'number') return `<c r="${at}"><v>${v}</v></c>`;
      const text = typeof v === 'string' ? v : v.text;
      if (typeof v !== 'string') {
        if (v.via !== 'relation') return `<c r="${at}" t="str"><f>${esc(`HYPERLINK("${v.link}","${text.replace(/"/g, '""')}")`)}</f><v>${esc(text)}</v></c>`;
        links.push([at, v.link]);
      }
      if (style === 'inline') return `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
      shared.push(text);
      return `<c r="${at}" t="s"><v>${shared.length - 1}</v></c>`;
    }).join('')}</row>`).join('');
    files[`xl/worksheets/sheet${n + 1}.xml`] = strToU8(`<worksheet><sheetData>${rows}</sheetData><hyperlinks>${links.map(([at], i) => `<hyperlink ref="${at}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks></worksheet>`);
    files[`xl/worksheets/_rels/sheet${n + 1}.xml.rels`] = strToU8(`<Relationships>${links.map(([, to], i) => `<Relationship Id="rId${i + 1}" Target="${esc(to)}" TargetMode="External"/>`).join('')}</Relationships>`);
  });
  files['xl/workbook.xml'] = strToU8(`<workbook><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  files['xl/_rels/workbook.xml.rels'] = strToU8(`<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`);
  files['xl/sharedStrings.xml'] = strToU8(`<sst>${shared.map((s) => `<si><r><t xml:space="preserve">${esc(s.slice(0, 2))}</t></r><r><t xml:space="preserve">${esc(s.slice(2))}</t></r></si>`).join('')}</sst>`);
  return zipSync(files);
}

/** The plan laid out as the spreadsheet lays it out, ready to be bent out of shape by a test. */
export function sheetsOf(p: Plan, via: 'formula' | 'relation' = 'formula'): Book {
  const yt = (text: string, id: string): Val => ({ text, link: `https://youtu.be/${id}`, via });
  const sectionRows: Val[][] = p.guide.flatMap((s) => [
    [s.title],
    ...s.items.map((i): Val[] => [i.label, i.text]),
    ...(s.items.some((i) => /^warm/i.test(i.label)) ? [['Warm-up video', yt(p.warmup.title, p.warmup.video)], ['Cool-down video', yt(p.cooldown.title, p.cooldown.video)]] as Val[][] : []),
  ]);
  return {
    Overview: [
      [p.title], [p.summary], [],
      ['Day', 'Focus', 'Exercises', 'Total sets', 'Open'],
      ...p.days.map((d): Val[] => [WEEKDAYS[d.weekday] ?? '', d.focus, d.note || d.exercises.map((e) => e.moves.main.name).join(', '), dayTotalSets(d) || null]),
      ...sectionRows,
    ],
    Workout: [
      ['Workout plan'], ['Back'],
      ['Day', '#', 'Exercise', 'Works on', 'Video', 'Easier variation', 'Harder variation', 'Sets', 'Reps', 'Pause between reps', 'Rest between sets', 'Weight used', 'Done', 'Notes'],
      ...p.days.filter((d) => d.exercises.length).flatMap((d): Val[][] => [
        [WEEKDAYS[d.weekday] ?? '', null, d.focus],
        ...d.exercises.map((e): Val[] => [WEEKDAYS[d.weekday] ?? '', e.slot, e.moves.main.name, e.worksOn, yt('Watch', e.moves.main.video), yt(e.moves.easier.name, e.moves.easier.video),
          yt(e.moves.harder.name, e.moves.harder.video), e.sets, /^\d+$/.test(e.target.raw) ? Number(e.target.raw) : e.target.raw, e.pause, e.rest.raw]),
      ]),
    ],
    Diet: [
      ['Diet plan'], ['Back'],
      ['Day', 'Meal', 'Eggetarian', 'Calories', 'Protein (g)', 'Vegetarian', 'Calories', 'Protein (g)'],
      ...p.diet.days.flatMap((d): Val[][] => {
        const name = WEEKDAYS[d.weekday] ?? '';
        const egg = dietTotals(d.meals, 'egg');
        const veg = dietTotals(d.meals, 'veg');
        return [
          ...d.meals.map((m): Val[] => [name, m.name, m.egg.text, m.egg.kcal, m.egg.protein, m.veg.text, m.veg.kcal, m.veg.protein]),
          [name, 'Day total', null, egg.kcal, egg.protein, null, veg.kcal, veg.protein],
        ];
      }),
      [], ...p.diet.notes.map((n): Val[] => [n]),
    ],
    Progress: [
      ['Weekly progress'], ['Back'],
      ['Week', 'Date', 'Weight (kg)', 'Waist (cm)', 'Hips (cm)', 'Workouts (of 6)', 'Hip thrust best (kg)', 'Sleep (hours)', 'Notes'],
      ...Array.from({ length: p.progressWeeks }, (_, i): Val[] => [i + 1]),
    ],
  };
}
export const rowWith = (rows: Val[][] | undefined, text: string): Val[] => {
  const row = rows?.find((r) => r.includes(text));
  if (!row) throw new Error(`no row with ${text}`);
  return row;
};
