/* Partage depuis Android vers NpBeat (service worker). L'envoi arrive en POST sur « partage » : les fichiers et le texte sont rangés
   dans la base npbeat-attente, puis l'application s'ouvre, montre ce qui est reçu et attend un appui. Rien n'est analysé ni mis en cache ici.
   Une page web quelconque peut aussi poster à cette adresse : seul un envoi venu du système (Sec-Fetch-Site: none) est accepté. */
(() => {
  const ICI = new URL('partage', registration.scope).pathname, MAX = 20, OCTETS = 4e8;
  const base = () => new Promise((r, j) => { const q = indexedDB.open('npbeat-attente', 1); q.onupgradeneeded = () => { for (const s of ['f', 't']) if (!q.result.objectStoreNames.contains(s)) q.result.createObjectStore(s, { keyPath: 'id' }); }; q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
  const bon = f => f instanceof File && f.size > 0 && (/^(audio|video)\//.test(f.type) || /\.(mp3|m4a|wav|ogg|opus|flac|aac|mp4|webm|json)$/i.test(f.name) || f.type === 'application/json');
  async function recevoir(r) {
    const D = await r.formData(), txt = k => { const v = D.get(k); return typeof v === 'string' ? v.slice(0, 20000) : ''; }, L = []; let o = 0, refus = 0;
    for (const f of D.getAll('sons')) { if (!bon(f) || L.length >= MAX || o + f.size > OCTETS) { refus++; continue; } o += f.size; L.push(f); }
    const T = { id: 't' + Date.now(), titre: txt('title'), texte: txt('text'), url: txt('url') }, b = await base(), at = Date.now();
    await new Promise((ok, ko) => { const t = b.transaction(['f', 't'], 'readwrite'); t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error);
      /* Ce qui avait été partagé avant sans être confirmé est remplacé : la réserve ne grossit pas */
      const s = t.objectStore('f'), c = s.openCursor(); c.onsuccess = () => { const x = c.result; if (x) { if (x.value.etat === 'recu') x.delete(); x.continue(); return; } L.forEach((f, i) => s.put({ id: 'r' + at.toString(36) + i, nom: f.name.slice(0, 160), type: f.type.slice(0, 60), f, at: at + i, etat: 'recu', essais: 0 })); };
      t.objectStore('t').clear(); if (T.texte || T.url || T.titre && !L.length) t.objectStore('t').put(T); });
    b.close(); return refus;
  }
  addEventListener('fetch', e => {
    const u = new URL(e.request.url); if (u.origin !== location.origin || u.pathname !== ICI) return;
    const aller = q => Response.redirect(registration.scope + (q ? '?' + q : ''), 303);
    if (e.request.method !== 'POST' || e.request.headers.get('sec-fetch-site') !== 'none') return e.respondWith(aller(''));
    e.respondWith(recevoir(e.request).then(n => aller('recu=' + (n ? 'refus' + n : '1')), () => aller('recu=echec')));
  });
})();
