// Drives the built app in the installed Chrome, from a subfolder, through everything a visitor does.
// npm run test:browser            both sizes
// npm run test:browser -- 390     one size
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { type Browser, chromium } from 'playwright-core';
import { sheetsOf, plan, rowWith, workbook } from '../test/helpers.ts';
import { serve } from './serve.ts';

const root = join(import.meta.dirname, '..');
const out = join(root, '.scratch/pages/sixday');
const shots = join(root, '.scratch/shots');
mkdirSync(shots, { recursive: true });
const build = (): void => { execFileSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', 'web', '--base=/sixday/', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' }); };
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let checks = 0;
const ok = (value: unknown, what: string): void => { checks++; assert.ok(value, what); };
const same = (a: unknown, b: unknown, what: string): void => { checks++; assert.deepEqual(a, b, what); };

async function run(browser: Browser, url: string, width: number): Promise<void> {
  const phone = width < 800;
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, reducedMotion: 'reduce', colorScheme: 'light', acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  context.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await context.route(/youtube/, (r) => r.fulfill({ contentType: 'text/html', body: '<title>player</title><body style="background:#222">' }));
  const wide = async (where: string): Promise<void> => {
    const over = await page.evaluate(() => ({ d: document.documentElement.scrollWidth - innerWidth, who: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.sr')).slice(0, 3).map((e) => `${e.tagName}.${e.className}`) }));
    ok(over.d <= 0, `${width} ${where}: page is ${over.d}px too wide: ${over.who.join(', ')}`);
  };
  /** Layout, contrast and accessibility in both themes, with a screenshot of each. */
  const look = async (name: string): Promise<void> => {
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await wide(name);
      await page.evaluate(axe);
      const bad = await page.evaluate(async () => {
        const w = window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] }> } };
        return (await w.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], rules: { region: { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.html.slice(0, 120)} ${n.failureSummary.slice(0, 220)}`).join(' | ')}`);
      });
      same(bad, [], `${width} ${name} ${theme}: accessibility`);
      await page.screenshot({ path: join(shots, `${name}-${width}-${theme}.png`) });
    }
    await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  };
  const press = (name: string | RegExp): Promise<void> => page.getByRole('button', { name }).first().click();
  const heading = async (text: string): Promise<void> => { await page.getByRole('heading', { level: 1, name: text }).waitFor(); checks++; };
  const nav = (name: string): Promise<void> => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
  const clockText = (): Promise<string> => page.getByRole('timer').innerText();

  // Wednesday 14 January 2026. The clock is ours, so rests can be slept through.
  await page.clock.install({ time: new Date('2026-01-14T18:00:00') });
  await page.goto(url);
  await heading('Quads and calves');
  await look('today');
  await page.getByRole('button', { name: /^Sunday, rest/ }).click();
  await heading('Rest');
  await page.getByRole('button', { name: /^Monday/ }).click();
  await heading('Glutes and hamstrings');

  // Details of one exercise, and the player: nothing from YouTube until play is pressed.
  await page.locator('summary').first().click();
  await page.getByText('Glute Bridge').click();
  same(outside, [], 'no outside request before play');
  await page.getByRole('button', { name: 'Play video: Glute Bridge' }).click();
  same(await page.locator('iframe').getAttribute('src'), 'https://www.youtube-nocookie.com/embed/sh63qy5EV_8?autoplay=1&playsinline=1&rel=0', 'player address');
  same(await page.locator('.detail a').getAttribute('href'), 'https://www.youtube.com/watch?v=sh63qy5EV_8', 'watch link');
  await wide('open exercise');

  // Keyboard only: start the workout and log the first set.
  await page.reload();
  await heading('Quads and calves');
  for (let i = 0; i < 12 && !(await page.evaluate(() => document.activeElement?.textContent === 'Start workout')); i++) await page.keyboard.press('Tab');
  ok(await page.evaluate(() => { const s = getComputedStyle(document.activeElement as Element); return document.activeElement?.textContent === 'Start workout' && s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) >= 3; }), 'start button shows focus');
  await page.keyboard.press('Enter');
  await heading('Warm up');
  await page.clock.fastForward(400);
  await look('warmup');
  await press('Safety');
  ok(await page.getByRole('dialog').getByText('sharp pain').isVisible(), 'safety notes in the workout');
  await page.keyboard.press('Escape');
  same(await page.getByRole('dialog').count(), 0, 'Escape closes the dialog');
  await press('Start first exercise');
  await heading('Goblet Squat');
  await page.getByLabel('Weight kg').fill('14');
  await page.getByLabel('Reps', { exact: true }).fill('12');
  await look('work');
  await page.getByLabel('Reps', { exact: true }).press('Enter');
  await heading('Rest');
  same(await clockText(), '1:30', 'rest from the sheet');
  await page.clock.runFor(20_000);
  same(await clockText(), '1:10', 'rest counts down');
  await look('rest');
  await press('+15 sec');
  await page.clock.runFor(400);
  ok(/^1:2[45]$/.test(await clockText()), 'rest can be extended');

  // Reload mid-rest, then sleep through the end of it.
  await page.reload();
  await heading('Rest');
  ok(/^1:2\d$/.test(await clockText()), `rest survives a reload (${await clockText()})`);
  await page.clock.fastForward(20 * 60_000);
  await heading('Goblet Squat');
  ok(await page.getByText(/Rest is over, 1[89] min .*ago/).isVisible(), 'a long sleep ends the rest');
  same(await page.getByLabel('Weight kg').inputValue(), '14', 'weight carried over');

  // Bad input is refused; the easier version can be used for one set; a set can be corrected.
  await page.getByLabel('Reps', { exact: true }).fill('lots');
  await press('Log set 2');
  ok(await page.getByRole('alert').isVisible(), 'bad reps are refused');
  await press('Easier or harder');
  await look('swap');
  await page.getByRole('dialog').getByText('Bodyweight Box Squat').click();
  await press('Use Bodyweight Box Squat');
  await heading('Bodyweight Box Squat');
  await press('Log set 2');
  await press(/^Set 1 ?: 14 kg × 12/);
  await page.getByRole('dialog').getByLabel('Weight kg').fill('16');
  await press('Save set');
  ok(await page.getByRole('button', { name: /^Set 1 ?: 16 kg × 12/ }).isVisible(), 'set corrected');
  for (const n of [3, 4]) { await press(`Start set ${n} now`); await press(`Log set ${n}`); }
  ok(await page.getByText(/^Next: Leg Press/).isVisible(), 'next exercise offered');
  await look('between');
  await press('Next exercise');
  await heading('Leg Press');
  await press('Skip exercise');
  await heading('Walking Lunge');
  ok(await page.getByText('reps each leg').isVisible(), '"each leg" is spelled out');

  // Leave, look elsewhere, come back.
  await press('Leave');
  await press('Keep it open for later');
  await page.getByText('4 of 19 sets logged').waitFor();
  await press('Carry on');
  await heading('Walking Lunge');
  await press('Leave');
  await press('Skip to cool-down');
  await heading('Cool down');
  await look('cooldown');
  await press('Finish workout');
  await heading('Workout done');
  await look('summary');
  ok(page.url().includes('/sixday/history/'), 'summary has its own address');
  await page.reload();
  await heading('Workout done');

  // Saturday: a held time and an exercise with no rest.
  await nav('Today');
  await page.getByRole('button', { name: /^Wednesday, done, today/ }).waitFor();
  await page.getByRole('button', { name: /^Monday/ }).click();
  await press('Start workout');
  await page.getByRole('button', { name: /^6\. Plank/ }).click();
  await press('Start timer');
  await page.clock.runFor(31_000);
  ok(await page.getByText('30 sec reached').isVisible(), 'lower end of the range is called');
  await look('hold');
  await page.reload();
  await page.clock.runFor(5_000);
  await press('Stop and log');
  ok(await page.getByRole('button', { name: /^Set 1 ?: 3[5-9] sec/ }).isVisible(), 'held time logged across a reload');
  await press('Leave');
  await press(/^Discard it/);
  await page.getByRole('button', { name: /^Saturday/ }).click();
  await press('Start workout');
  await page.getByRole('button', { name: /^6\. Incline Treadmill/ }).click();
  await press('Start timer');
  await page.clock.fastForward(21 * 60_000);
  await page.clock.runFor(300);
  same(await clockText(), '0:00', 'a single long time counts down');
  await press('Stop and log');
  await press('Extra set');
  await press('Type it in');
  await press('Log set 2');
  same(await page.getByRole('timer').count(), 0, '"Not needed" means no rest');
  await press('Leave');
  await press(/^Discard it/);

  // Meals.
  await nav('Diet');
  await heading('Wednesday meals');
  await page.getByText('Breakfast', { exact: true }).click();
  await page.getByText('Lunch', { exact: true }).click();
  same(await page.locator('.gauge b').allInnerTexts(), ['825', '50'], 'meals add up');
  await page.getByText('Vegetarian', { exact: true }).click();
  same(await page.locator('.gauge b').allInnerTexts(), ['980', '44'], 'vegetarian numbers');
  same(await page.locator('.gauge span').allInnerTexts(), ['of 1,980 kcal', 'of 99 g'], 'planned totals');
  await look('diet');

  // Progress: empty, sample on and off, then a real week.
  await nav('Progress');
  await heading('Progress');
  await nav('Settings');
  await page.getByText('Show sample history').click();
  await nav('Progress');
  await page.getByText('This is sample history.').waitFor();
  await page.getByRole('img', { name: /Body weight/ }).focus();
  await page.keyboard.press('ArrowLeft');
  ok(await page.locator('.tip').isVisible(), 'chart readable by keyboard');
  await look('progress');
  await page.getByText('Best lifts', { exact: true }).click();
  ok(await page.getByRole('heading', { name: /Best set: Barbell Hip Thrust/ }).isVisible(), 'lift chart');
  await page.screenshot({ path: join(shots, `progress-full-${width}.png`), fullPage: true });
  await press('Remove sample history');
  same(await page.locator('.history li').count(), 1, 'only the real workout is left');
  await press('Add this week');
  await page.getByRole('textbox', { name: /^Weight/ }).fill('61.5');
  await page.getByRole('textbox', { name: /^Waist/ }).fill('74');
  await look('weekform');
  await press('Save week 1');
  await page.getByRole('button', { name: /^Change week 1/ }).waitFor();

  // Pounds, backup, erase, restore, CSV.
  await nav('Settings');
  await page.getByText('lb', { exact: true }).click();
  await look('settings');
  const save = async (name: string): Promise<string> => { const [d] = await Promise.all([page.waitForEvent('download'), press(name)]); return readFileSync(await d.path(), 'utf8'); };
  const json = await save('Save full backup');
  const csv = await save('Sets as CSV');
  same(JSON.parse(json).records.length, 1, 'backup holds the workout');
  await press('Erase everything');
  await page.getByRole('dialog').getByRole('button', { name: 'Erase everything' }).click();
  await page.getByText('You have 0 workouts and 0 weekly entries').waitFor();
  const give = (name: string, body: Uint8Array | string): Promise<void> => page.locator(name.endsWith('.xlsx') ? 'input[accept=".xlsx"]' : 'input[accept=".json,.csv"]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
  await give('x.json', '{"app":"sixday"');
  await page.getByText('This file is not a Sixday backup.').waitFor();
  await give('sets.csv', csv);
  await page.getByText('You have 1 workout and 0').waitFor();
  await give('backup.json', json);
  await press('Replace with the backup');
  await page.getByText('You have 1 workout and 1 weekly entry').waitFor();
  await nav('Progress');
  ok(await page.getByText('135.6 lb').first().isVisible(), 'weights shown in pounds');

  // The visitor's own workbook: one with a mistake, then a good one with a filled week.
  await nav('Settings');
  const broken = sheetsOf(plan);
  rowWith(broken.Workout, 'Goblet Squat')[8] = 'some';
  await give('mine.xlsx', workbook(broken));
  await page.getByText('Workout I19').waitFor();
  await look('workbook-error');
  await press('Close');
  const mine = sheetsOf(plan);
  rowWith(mine.Workout, 'Goblet Squat')[2] = 'Front Squat';
  (mine.Progress ?? [])[4] = [2, 46043, 61, 73.5];
  await give('mine.xlsx', workbook(mine));
  await press('Use this plan');
  await page.getByText('1 week of progress added').waitFor();
  await nav('Today');
  await page.locator('.what b', { hasText: 'Front Squat' }).waitFor();
  await nav('Guide');
  await heading('Guide');
  await look('guide');

  // Offline, on an address that only the client knows.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.goto(`${url}diet`);
  await heading('Wednesday meals');
  await nav('Today');
  await page.locator('summary').first().click();
  await page.getByText('Videos need a connection').waitFor();
  await context.setOffline(false);

  same([...new Set(outside.map((u) => new URL(u).host))], ['www.youtube-nocookie.com'], 'only the player was contacted');
  same(errors, [], `${width}: console`);
  await context.close();
}

/** A new version waits for a yes, then takes over without losing anything. */
async function update(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  const sw = join(out, 'sw.js');
  const old = readFileSync(sw, 'utf8');
  writeFileSync(sw, old.replace(/VERSION = '\w+'/, "VERSION = 'next'"));
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()).then(() => undefined));
  await page.getByText('A new version of Sixday is ready.').waitFor();
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Update now' }).click()]);
  await page.getByRole('heading', { level: 1 }).waitFor();
  ok((await page.evaluate(() => caches.keys())).includes('sixday-next'), 'new version in place');
  same(await page.getByText('A new version of Sixday is ready.').count(), 0, 'notice gone');
  writeFileSync(sw, old);
  await context.close();
}

if (!process.argv.includes('--no-build')) build();
const { server, url } = await serve(out, '/sixday/');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const only = Number(process.argv.find((a) => /^\d+$/.test(a)));
const results = await Promise.allSettled([...(only ? [only] : [1440, 390]).map((w) => run(browser, url, w))]);
if (!only) results.push(...await Promise.allSettled([update(browser, url)]));
await browser.close();
server.close();
const failed = results.filter((r) => r.status === 'rejected');
for (const f of failed) console.error(f.reason instanceof Error ? `${f.reason.message.slice(0, 1800)}\n${f.reason.stack?.split('\n').find((l) => l.includes('browser.ts:')) ?? ''}` : f.reason);
console.log(`${checks} browser checks, ${failed.length ? `${failed.length} runs failed` : 'all passed'}.`);
process.exit(failed.length ? 1 : 0);
