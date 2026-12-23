const version = 'easy-gym-v10';
const files = ['./', 'index.html', 'style.css', 'designs.css', 'app.js', 'analysis.js', 'session.js', 'rest.js', 'charts.js', 'store.js', 'i18n.js', 'import/xml.js', 'import/zip.js', 'import/extract-docx.js', 'import/structure.js', 'import/structure-bb.js', 'import/notation.js', 'import/calc.js', 'import/inflate.js', 'manrope.woff2', 'icon-192.png', 'icon-512.png', 'easy-gym.webmanifest'];
self.oninstall = e => { self.skipWaiting(); e.waitUntil(caches.open(version).then(c => c.addAll(files.map(f => new Request(f, {cache: 'reload'}))))); };
self.onactivate = e => e.waitUntil((async () => {
  // Only touch our own caches: other apps on the same origin keep theirs.
  for (const key of await caches.keys()) if (/^easy-gym-v\d+$/.test(key) && key !== version) await caches.delete(key);
  await clients.claim();
})());
// Network first with a short timeout, so a new release shows up when the phone is online and a bad
// connection in the gym falls back to the cache quickly. Only install fills the cache: the offline
// copy is always one complete release, never a mix of files fetched at different times.
self.onfetch = e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(version);
    const cached = () => cache.match(e.request, {ignoreSearch: true});
    const network = fetch(e.request, {cache: 'no-cache'});
    const timeout = new Promise(resolve => setTimeout(resolve, 3500, null));
    try {
      const first = await Promise.race([network, timeout]);
      if (first) return first;
      return (await cached()) ?? await network;
    } catch {
      return (await cached()) ?? Response.error();
    }
  })());
};
