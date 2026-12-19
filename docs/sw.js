const version = 'easy-gym-v4';
const files = ['./', 'index.html', 'style.css', 'app.js', 'analysis.js', 'store.js', 'i18n.js', 'import/xml.js', 'import/zip.js', 'import/extract-docx.js', 'import/structure.js', 'import/structure-bb.js', 'import/notation.js', 'import/calc.js', 'import/inflate.js', 'icon-192.png', 'icon-512.png', 'easy-gym.webmanifest'];
self.oninstall = e => { self.skipWaiting(); e.waitUntil(caches.open(version).then(c => c.addAll(files.map(f => new Request(f, {cache: 'reload'}))))); };
self.onactivate = e => e.waitUntil((async () => {
  // Only touch our own caches: other apps on the same origin keep theirs.
  for (const key of await caches.keys()) if (/^easy-gym-v\d+$/.test(key) && key !== version) await caches.delete(key);
  await clients.claim();
})());
// Network first, so a new release shows up as soon as the phone is online; the cache keeps it working offline.
self.onfetch = e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(version);
    try {
      const response = await fetch(e.request, {cache: 'no-cache'});
      if (response.ok) cache.put(e.request, response.clone());
      return response;
    } catch {
      return (await cache.match(e.request, {ignoreSearch: true})) ?? Response.error();
    }
  })());
};
