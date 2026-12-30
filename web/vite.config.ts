import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig } from 'vite';

// The only outside address the page may ever reach is the YouTube player.
const CSP = [
  "default-src 'self'", "img-src 'self' data:", "style-src 'self'", 'frame-src https://www.youtube-nocookie.com',
  "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

/** After the build: lists every file for the service worker, and copies the page for deep links. */
function offline(): Plugin {
  let out = '';
  return {
    name: 'sixday-offline',
    apply: 'build',
    configResolved(c) { out = resolve(c.root, c.build.outDir); },
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
        .map((f) => join(f.parentPath, f.name).slice(out.length + 1).replaceAll('\\', '/'))
        .filter((f) => f !== 'sw.js' && f !== '404.html').sort();
      const worker = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8');
      const hash = createHash('sha256').update(worker);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      writeFileSync(join(out, 'sw.js'), worker.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace("['__FILES__']", JSON.stringify(files)));
      copyFileSync(join(out, 'index.html'), join(out, '404.html'));
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), offline()],
  build: { target: 'es2023', outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
});
