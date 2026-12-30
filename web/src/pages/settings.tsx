import { type ReactNode, useRef, useState } from 'react';
import { type Data, BackupError, fromCsv, fromJson, mealsCsv, setsCsv, toJson, weeksCsv } from '../../../core/backup.ts';
import { localDay } from '../../../core/dates.ts';
import type { ImportResult } from '../../../core/importer.ts';
import type { WeekEntry } from '../../../core/stats.ts';
import { unlockSound, signal } from '../device.ts';
import { addCsv, eraseAll, loadPlan, replaceAll, saveSettings, usePlan, useStore } from '../store.ts';
import { Choice, Dialog, Title, plural } from '../ui.tsx';

type Theme = 'system' | 'light' | 'dark';
function readTheme(): Theme { try { const t = localStorage.getItem('sixday-theme'); return t === 'light' || t === 'dark' ? t : 'system'; } catch { return 'system'; } }
function applyTheme(t: Theme): void {
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { if (t === 'system') localStorage.removeItem('sixday-theme'); else localStorage.setItem('sixday-theme', t); } catch { /* It still applies until the page closes. */ }
}
function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;
}
function FileButton({ children, accept, onFile }: { children: ReactNode; accept: string; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return <><button type="button" className="line" onClick={() => ref.current?.click()}>{children}</button>
    <input ref={ref} type="file" hidden accept={accept} aria-label={String(children)} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} /></>;
}

export function Settings() {
  const s = useStore();
  const plan = usePlan();
  const [theme, setTheme] = useState(readTheme);
  const [message, setMessage] = useState<{ bad: boolean; text: string } | null>(null);
  const [sheet, setSheet] = useState<(ImportResult & { file: string }) | null>(null);
  const [backup, setBackup] = useState<Data | null>(null);
  const [erasing, setErasing] = useState(false);
  const stamp = localDay(Date.now());
  const say = (text: string, bad = false): void => setMessage({ text, bad });

  const openWorkbook = async (f: File): Promise<void> => {
    setMessage(null);
    try {
      const { importWorkbook } = await import('../../../core/importer.ts');
      setSheet({ ...importWorkbook(new Uint8Array(await f.arrayBuffer())), file: f.name });
    } catch (e) { say(e instanceof Error ? e.message : 'This file could not be read.', true); }
  };
  const openBackup = async (f: File): Promise<void> => {
    setMessage(null);
    if (f.size > 50 * 1024 * 1024) return say('This file is too large to be a Sixday backup.', true);
    try {
      const text = await f.text();
      if (/^\s*\{/.test(text)) return setBackup(fromJson(text));
      const d = fromCsv(text);
      addCsv(d);
      say(`Added ${[d.records && plural(d.records.length, 'workout'), d.weeks && plural(d.weeks.length, 'week'), d.meals && `meals for ${plural(d.meals.length, 'day')}`].filter(Boolean).join(', ')}. Entries with the same workout, week or date were replaced.`);
    } catch (e) { say(e instanceof BackupError ? e.message : 'This file could not be read.', true); }
  };
  const errors = sheet?.issues.filter((i) => i.level === 'error') ?? [];
  const warnings = sheet?.issues.filter((i) => i.level === 'warning') ?? [];
  const dated = (sheet?.weeks ?? []).filter((w): w is WeekEntry => w.date !== null);
  return (
    <div className="page settings">
      <Title>Settings</Title>
      <div aria-live="polite">{message && <p className={message.bad ? 'problem' : 'good'}>{message.text}</p>}</div>
      <section><h2>Display</h2>
        <Choice label="Weights in" hideLabel={false} value={s.settings.unit} options={[['kg', 'kg'], ['lb', 'lb']]} onChange={(unit) => saveSettings({ unit })} />
        <Choice label="Theme" hideLabel={false} value={theme} options={[['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(t) => { setTheme(t); applyTheme(t); }} />
      </section>
      <section><h2>During a workout</h2>
        <Switch label="Sound when rest ends" on={s.settings.sound} onChange={(sound) => { saveSettings({ sound }); if (sound) { unlockSound(); setTimeout(signal, 150); } }} />
        <Switch label="Vibrate when rest ends" hint={'vibrate' in navigator ? undefined : 'This device cannot vibrate from a web page.'} on={s.settings.vibrate} onChange={(vibrate) => saveSettings({ vibrate })} />
        <Switch label="Keep the screen on" hint={'wakeLock' in navigator ? undefined : 'This browser does not offer it.'} on={s.settings.awake} onChange={(awake) => saveSettings({ awake })} />
      </section>
      <section><h2>Your plan</h2>
        <p>{s.customPlan ? `You are using your own workbook: ${plan.title}.` : 'You are using the plan that comes with Sixday.'} To use a changed copy of the sheet, download it as an Excel file (.xlsx) and open it here. It is read on this device and not sent anywhere.</p>
        <div className="row"><FileButton accept=".xlsx" onFile={(f) => void openWorkbook(f)}>Open a workbook</FileButton>
          {s.customPlan && <button type="button" className="line" onClick={() => { loadPlan(null); say('Back to the plan that comes with Sixday.'); }}>Go back to the original plan</button>}</div>
      </section>
      <section><h2>Sample history</h2>
        <Switch label="Show sample history" hint="Invented numbers, to see what the charts look like. Your own entries are hidden meanwhile, not changed. Saving a workout switches it off." on={s.settings.sample} onChange={(sample) => saveSettings({ sample })} />
      </section>
      <section><h2>Backup</h2>
        <p>Everything is kept in this browser only. Clearing its data deletes your history, so save a backup now and then. You have {plural(s.records.length, 'workout')} and {plural(s.weeks.length, 'weekly entry')}.{s.session && ' A workout in progress is not part of a backup until you finish it.'}</p>
        <div className="row"><button type="button" className="line" onClick={() => download(`sixday-${stamp}.json`, toJson({ settings: s.settings, records: s.records, weeks: s.weeks, meals: s.meals, customPlan: s.customPlan }, Date.now()), 'application/json')}>Save full backup</button>
          <FileButton accept=".json,.csv" onFile={(f) => void openBackup(f)}>Restore from a file</FileButton></div>
        <p>For a spreadsheet:</p>
        <div className="row"><button type="button" className="line" onClick={() => download(`sixday-sets-${stamp}.csv`, setsCsv(s.records), 'text/csv')}>Sets as CSV</button>
          <button type="button" className="line" onClick={() => download(`sixday-weeks-${stamp}.csv`, weeksCsv(s.weeks), 'text/csv')}>Weeks as CSV</button>
          <button type="button" className="line" onClick={() => download(`sixday-meals-${stamp}.csv`, mealsCsv(s.meals), 'text/csv')}>Meals as CSV</button></div>
      </section>
      <section><h2>Privacy</h2>
        <p>There is no account and no tracking. The only outside connection is to YouTube, and only after you press play on a video.</p>
        <button type="button" className="line danger" onClick={() => setErasing(true)}>Erase everything</button>
      </section>

      {sheet && (
        <Dialog title={sheet.plan ? 'Use this plan?' : 'This workbook needs fixing'} onClose={() => setSheet(null)}>
          {sheet.plan ? <p><b>{sheet.plan.title}</b> from {sheet.file}: {plural(sheet.plan.days.reduce((n, d) => n + d.exercises.length, 0), 'exercise')} over {plural(sheet.plan.days.filter((d) => d.exercises.length).length, 'day')}. Your history stays.{dated.length > 0 && ` The Progress tab has ${plural(dated.length, 'filled week')}; any you have not logged here will be added.`}</p>
            : <p>{plural(errors.length, 'thing')} in {sheet.file} must be put right first. Your current plan has not changed.</p>}
          {errors.length > 0 && <ul className="issues">{errors.map((i, n) => <li key={n}><b>{i.sheet} {i.cell}</b> {i.message}</li>)}</ul>}
          {warnings.length > 0 && <details open={!!sheet.plan}><summary>{plural(warnings.length, 'note')} about the sheet</summary><ul className="issues">{warnings.map((i, n) => <li key={n}><b>{i.sheet} {i.cell}</b> {i.message}</li>)}</ul></details>}
          {sheet.plan && <div className="action"><button type="button" className="big" onClick={() => { const added = loadPlan(sheet.plan, dated); setSheet(null); say(`Your workbook is now the plan.${added ? ` ${plural(added, 'week')} of progress added.` : ''}`); }}>Use this plan</button></div>}
        </Dialog>
      )}
      {backup && (
        <Dialog title="Replace what is here?" onClose={() => setBackup(null)}>
          <p>The backup has {plural(backup.records.length, 'workout')} and {plural(backup.weeks.length, 'weekly entry')}. It will replace the {plural(s.records.length, 'workout')} and {plural(s.weeks.length, 'weekly entry')} in this browser.</p>
          <div className="action"><button type="button" className="big" onClick={() => { replaceAll(backup); setBackup(null); say('Backup restored.'); }}>Replace with the backup</button></div>
        </Dialog>
      )}
      {erasing && (
        <Dialog title="Erase everything?" onClose={() => setErasing(false)}>
          <p>This deletes your workouts, weekly entries, meals, settings and any workbook you opened. It cannot be undone unless you have a backup.</p>
          <div className="action"><button type="button" className="big danger" onClick={() => { eraseAll(); setErasing(false); say('Everything has been erased.'); }}>Erase everything</button></div>
        </Dialog>
      )}
    </div>
  );
}
