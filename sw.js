// Adresse principale sans réseau : une icône installée avant le 1er janvier 2027 démarre ici. Seuls la page d'aiguillage et son script sont gardés.
// Le nom du cache ne commence pas par « npbeat- » : le service de l'application efface ceux-là. VERSION est écrite par construire.py.
const V = 'racine-a5ec287c9f53', F = ['./', 'racine.js'], CONNU = new Set(F.map(f => new URL(f, registration.scope).href));
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' }))))));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('racine-') && x !== V).map(x => caches.delete(x))))));
addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || !CONNU.has(u.origin + u.pathname)) return; e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request))); });
