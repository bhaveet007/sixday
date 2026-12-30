// npm run import -- "C:/path/to/plan.xlsx"
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { importWorkbook } from '../core/importer.ts';
import { dayTotalSets } from '../core/plan.ts';

const file = process.argv[2];
const out = join(import.meta.dirname, '../web/src/plan.json');
if (!file) {
  console.error('Give the path of the workbook: npm run import -- "C:/path/to/plan.xlsx"');
  process.exit(2);
}
try {
  const { plan, issues, weeks } = importWorkbook(readFileSync(file));
  for (const i of issues) console.log(`${i.level.toUpperCase().padEnd(8)}${i.sheet}!${i.cell}  ${i.message}`);
  if (!plan) {
    console.error(`\nNothing was written: fix the ${issues.filter((i) => i.level === 'error').length} errors above and run it again.`);
    process.exit(1);
  }
  writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
  const work = plan.days.filter((d) => d.exercises.length);
  console.log(`\nWrote ${out}`);
  console.log(`${work.length} workout days, ${work.reduce((n, d) => n + d.exercises.length, 0)} exercises, ${work.reduce((n, d) => n + dayTotalSets(d), 0)} sets, ${plan.diet.days.reduce((n, d) => n + d.meals.length, 0)} meals, ${issues.length} warnings.`);
  if (weeks.length) console.log(`The Progress tab has ${weeks.length} filled weeks. They are personal, so they were left out of the published plan. Load the workbook in the app to bring them in.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
