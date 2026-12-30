// Draws the PNG icons from web/public/icon.svg using the installed Chrome.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const dir = join(import.meta.dirname, '../web/public');
const svg = readFileSync(join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const [name, size, pad] of [['icon-192', 192, 0], ['icon-512', 512, 0], ['icon-maskable', 512, 60]] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}body{background:${pad ? '#111315' : 'transparent'};padding:${pad}px}svg{display:block;width:${size - pad * 2}px}</style>${svg}`);
  await page.screenshot({ path: join(dir, `${name}.png`), omitBackground: true });
}
await browser.close();
