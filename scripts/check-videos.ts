// Asks YouTube about every video in the plan, a few at a time, and lists any that cannot be embedded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plan } from '../core/plan.ts';

const plan = JSON.parse(readFileSync(join(import.meta.dirname, '../web/src/plan.json'), 'utf8')) as Plan;
const uses = new Map<string, string[]>();
const add = (id: string, where: string): void => { uses.set(id, [...(uses.get(id) ?? []), where]); };
add(plan.warmup.video, 'Warm-up');
add(plan.cooldown.video, 'Cool-down');
for (const d of plan.days) for (const e of d.exercises) for (const [k, m] of Object.entries(e.moves)) add(m.video, `day ${d.weekday + 1}, #${e.slot} ${k}: ${m.name}`);

const queue = [...uses.keys()];
const bad: string[] = [];
async function worker(): Promise<void> {
  for (let id = queue.shift(); id; id = queue.shift()) {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`;
    let why = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        why = res.ok ? '' : ({ 401: 'embedding is switched off', 403: 'private', 404: 'not found', 400: 'not a valid video' } as Record<number, string>)[res.status] ?? `HTTP ${res.status}`;
        if (res.ok && !((await res.json()) as { html?: string }).html) why = 'no player offered';
        if (res.status < 429) break;
      } catch (e) { why = e instanceof Error ? e.message : String(e); }
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
    if (why) bad.push(`${id}  ${why}  ${uses.get(id)?.join('; ')}`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
for (const [id, where] of uses) if (where.length > 1) console.log(`Used more than once: ${id}  ${where.join('; ')}`);
console.log(`${uses.size} videos checked, ${uses.size - bad.length} can be embedded.`);
for (const b of bad) console.log(`PROBLEM ${b}`);
process.exit(bad.length ? 1 : 0);
