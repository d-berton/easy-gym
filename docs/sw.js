const version = 'easy-gym-v1';
const files = ['./', 'index.html', 'style.css', 'app.js', 'analysis.js', 'store.js', 'i18n.js', 'import/xml.js', 'import/zip.js', 'import/extract-docx.js', 'import/structure.js', 'import/structure-bb.js', 'import/notation.js', 'import/calc.js', 'import/inflate.js', 'icon-192.png', 'icon-512.png', 'easy-gym.webmanifest'];
self.oninstall = e => e.waitUntil(caches.open(version).then(c => c.addAll(files)));
self.onactivate = e => e.waitUntil((async () => {
  // Only touch our own caches: other apps on the same origin keep theirs.
  for (const key of await caches.keys()) if (/^easy-gym-v\d+$/.test(key) && key !== version) await caches.delete(key);
  await clients.claim();
})());
self.onfetch = e => e.respondWith(caches.open(version).then(async c => (await c.match(e.request, {ignoreSearch: true})) || fetch(e.request)));
