# Sixday

Live: https://bhaveet007.github.io/sixday/

A six-day gym and diet plan you can follow set by set, on a phone propped up in the gym. The plan comes from a spreadsheet; the app adds the parts a spreadsheet cannot do.

- **Today** opens on the day's workout. The week is drawn as a loaded barbell: one plate per training day, filled in once it is done.
- **Guided workout**: warm-up, one exercise at a time, weight and reps for each set, a rest timer set from the sheet, a stopwatch for held exercises, easier and harder versions, last time's numbers, cool-down and a summary. Close the page halfway and it carries on where you left it.
- **Videos** play inside the app. Nothing is loaded from YouTube until you press play, and there is a separate link to watch on YouTube.
- **Diet**: eggetarian or vegetarian, meals to tick, calories and protein that add up.
- **Progress**: the sheet's weekly entries, charts, streak, history and personal bests. Sample history can be switched on to see the charts, and off again.
- **Installable, and works offline** apart from the videos. There is no account, no tracking and no server: everything stays in the browser.

## Run it

Needs Node 24 or newer, and Chrome for the browser checks.

```
npm install
npm run dev            # development
npm run build          # web/dist
npm test               # importer, timer, workout, statistics, backups
npm run test:browser   # the whole flow in Chrome at 1440 and 390 wide
npm run typecheck
```

To host it in a subfolder: `npx vite build web --base=/sixday/`. The build also writes `404.html`, so deep links work on GitHub Pages.

## Bring in a changed sheet

1. In Google Sheets choose File, Download, Microsoft Excel (.xlsx).
2. `npm run import -- "C:/path/to/plan.xlsx"`
3. `npm run check:videos` asks YouTube whether every video can still be embedded.

The importer writes `web/src/plan.json`. If something essential is missing it names the sheet and the cell, and writes nothing. If two parts of the sheet disagree (day totals against meals, set totals, the message tab against the workout tab) it says so and carries on, using the individual rows. Workbooks are ignored by git. Filled weeks in the Progress tab are personal, so they are never written to `plan.json`.

A visitor can also open their own copy of the workbook in Settings. It is read in the browser by the same code and is not uploaded.

## How it is put together

```
core/      plan, importer, workout, timer, statistics, backups: plain functions, no screen or storage
web/src/   React screens, IndexedDB, sound and wake lock
web/sw.js  offline copy of the app
scripts/   sheet import, video check, icons, browser checks
test/      unit tests
```

- **The workout is a state machine.** `step(session, event)` returns the next state and never reads the clock. That makes it easy to test, including with random sequences of events, and simple to save after every tap.
- **Timers store moments, not counts.** A rest is "ends at 18:04:30", so it is right after the phone sleeps or the page reloads.
- **A workout keeps its own copy of the exercises**, so changing the plan cannot disturb one in progress.
- **Weights are stored in kilograms.** Pounds are only a way of typing and showing them.
- **Sample history is worked out when needed and never saved**, so it cannot mix with real entries.
- **Updates wait for a yes.** A new version downloads in the background and takes over only when you press "Update now".
- **A strict content policy** lets the page contact nothing except its own files and the YouTube player.

## Good to know

- The sheet gives one target for all three versions of an exercise. Where a version is counted differently (a wall sit in place of a leg press), the app lets you count seconds instead of reps.
- The streak counts training days in a row. Rest days neither add to it nor break it.
- Clearing the browser's data deletes your history. Save a backup from Settings now and then.
- Calories, protein, exercises and safety notes are the sheet's own. This is not medical advice.

Built by [Bhaveet Kumar](https://bhaveet007.github.io/).
