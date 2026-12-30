// Keeps a full copy of the app for offline use. The build fills in the two values below.
// A new version is downloaded in the background and waits until the person chooses to switch.
const VERSION = '687b798d513a';
const FILES = ["assets/archivo-BiZWqQLQ.woff2","assets/importer-CC7WhrE9.js","assets/index-DqpF-cVL.css","assets/index-RNanIIlT.js","icon-192.png","icon-512.png","icon-maskable.png","icon.svg","index.html","manifest.webmanifest","theme.js"];
const CACHE = `sixday-${VERSION}`;
const page = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(new URL(f, self.registration.scope), { cache: 'reload' })))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Other sites share this address, so only our own caches are touched. The previous version
    // stays, because another open tab may still be running it.
    const old = (await caches.keys()).filter((k) => k.startsWith('sixday-') && k !== CACHE);
    await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', (event) => { if (event.data === 'switch') self.skipWaiting(); });
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const mine = await caches.open(CACHE);
    if (request.mode === 'navigate') return (await mine.match(page)) ?? fetch(request);
    return (await mine.match(request)) ?? (await caches.match(request)) ?? fetch(request);
  })());
});
