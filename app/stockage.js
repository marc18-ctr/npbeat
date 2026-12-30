/* NpBeat, stockage sur l'appareil. Une seule porte d'entrée pour lire et écrire les titres et les listes.
   - Le son est rangé à part (table sons) : corriger un accord ne réécrit plus tout le fichier audio.
   - Chaque correction est notée tout de suite dans un journal par titre (localStorage), effacé quand la base a confirmé.
   - Deux onglets ouverts : avant d'écrire, la version en place est relue ; si un autre onglet l'a changée, les deux sont réunies.
   - Un titre abîmé est mis de côté, jamais effacé, et n'empêche pas les autres de s'ouvrir. */
const NpStock = d => {
  const { project, clean, toast } = d, mem = new Map(), base = new WeakMap(), sonVu = new Map(), J = 'npj:'; let dbp = null; const abimes = new Set();
  const valide = s => !!s && Array.isArray(s.beats) && s.beats.length >= 4 && (Array.isArray(s.slots) && s.slots.length === 2 * s.beats.length || Array.isArray(s.chords)) && s.key && s.meter > 0 && s.dur >= 0;
  const reparer = s => { s.sections ||= {}; s.lyrics ||= []; s.pitch ||= 0; s.speed ||= 1; s.phase ||= 0; s.title = String(s.title || 'Sans titre'); if (!s.slots) { s.slots = s.chords.flatMap(c => [c, c]); delete s.chords; } return s; };
  const open = () => dbp ??= new Promise(r => { try {
    const q = indexedDB.open('grille', 2);
    q.onupgradeneeded = e => { const b = q.result, t = q.transaction; if (!b.objectStoreNames.contains('songs')) b.createObjectStore('songs', { keyPath: 'id' }); if (!b.objectStoreNames.contains('listes')) b.createObjectStore('listes', { keyPath: 'id' });
      if (!b.objectStoreNames.contains('sons')) { const S = b.createObjectStore('sons', { keyPath: 'id' }); if (e.oldVersion === 1) t.objectStore('songs').openCursor().onsuccess = x => { const c = x.target.result; if (!c) return; const s = c.value; if (s?.file) { S.put({ id: s.id, f: s.file }); delete s.file; s.son = 1; c.update(s); } c.continue(); }; } };
    q.onsuccess = () => { const b = q.result; b.onversionchange = () => { b.close(); dbp = null; }; r(b); }; q.onerror = () => r(null); q.onblocked = () => toast('Ferme les autres onglets NpBeat pour terminer la mise à jour.'); } catch { r(null); } });
  const lire = async (T, f) => { const b = await open(); if (!b) return null; return new Promise((r, j) => { try { const t = b.transaction(T, 'readonly'), q = f(t); t.oncomplete = () => r(Array.isArray(q) ? q.map(x => x.result) : q.result); t.onabort = t.onerror = () => j(t.error); } catch (e) { j(e); } }); };
  const ecrire = async (T, f) => { const b = await open(); if (!b) throw new Error('pas de base'); return new Promise((r, j) => { try { const t = b.transaction(T, 'readwrite'); f(t); t.oncomplete = () => r(true); t.onabort = () => j(t.error || new Error('refus')); } catch (e) { j(e); } }); };
  const marque = s => { try { base.set(s, { u: s.u || 0, j: project(s) }); } catch {} return s; };
  const canal = (() => { try { const c = new BroadcastChannel('npbeat'); c.onmessage = e => d.ailleurs?.(e.data.id); return c; } catch { return null; } })(), dire = id => { try { canal?.postMessage({ id }); } catch {} };
  let averti = false;

  /* Réunit la version de cet onglet et celle qu'un autre onglet a écrite entre-temps */
  function reunir(s, cur) { const b = base.get(s); if (!b || !valide(cur) || (cur.u || 0) === b.u || NpData.pareil(b.j, project(cur))) return false; const mine = project(s), autre = project(cur), m = NpData.fusion(b.j, mine, autre, (s.u || 0) >= (cur.u || 0) ? 'a' : 'b'), { id, at, ...o } = clean(JSON.parse(m.j)); Object.assign(s, o); if (m.conflits) s.hist = NpData.garder(cur.hist, autre, 'Autre onglet, corrections différentes au même endroit', Date.now()); return true; }

  /* Safari en navigation privée refuse les fichiers dans la base : leurs octets y sont alors rangés tels quels */
  const fic = x => x.f || (x.o8 ? new Blob([x.o8], { type: x.t || '' }) : undefined);

  const S = {
    abimes, valide,
    /* Efface les titres, les listes, les sons et le journal de cet appareil */
    vider: async () => { mem.clear(); sonVu.clear(); abimes.clear(); await ecrire(['songs', 'sons', 'listes'], t => { for (const T of ['songs', 'sons', 'listes']) t.objectStore(T).clear(); }); dire('l'); },
    all: async () => { const [A, F] = await lire(['songs', 'sons'], t => [t.objectStore('songs').getAll(), t.objectStore('sons').getAll()]).catch(() => null) || [[], []], f = new Map(F.map(x => [x.id, fic(x)])), o = []; abimes.clear();
      for (const s of A) { if (mem.has(s.id)) continue; if (!valide(s)) { abimes.add(s?.id); continue; } reparer(s); if (f.has(s.id)) { s.file = f.get(s.id); sonVu.set(s.id, s.file); } o.push(marque(s)); } o.push(...mem.values()); return o.sort((x, y) => (y.at || 0) - (x.at || 0)); },
    get: async id => { if (mem.has(id)) return mem.get(id); const r = await lire(['songs', 'sons'], t => [t.objectStore('songs').get(id), t.objectStore('sons').get(id)]).catch(() => null); if (!r || !valide(r[0])) { if (r?.[0]) abimes.add(id); return undefined; } const s = reparer(r[0]); if (r[1]) { s.file = fic(r[1]); sonVu.set(id, s.file); } return marque(s); },
    /* quiet : copie venue d'ailleurs, à ne pas renvoyer */
    put: async (s, quiet) => {
      if (!quiet) s.u = Math.max(Date.now(), (s.u || 0) + 1); let fondu = false; if (!s.demo && !quiet) S.noter(s);
      try {
        const cur = await lire('songs', t => t.objectStore('songs').get(s.id)); if (cur) fondu = reunir(s, cur);
        const { file, ...r } = s; if (file) r.son = 1; else delete r.son;
        const neuf = file && sonVu.get(s.id) !== file; await ecrire('songs', t => t.objectStore('songs').put(r));
        if (neuf) try { await ecrire('sons', t => t.objectStore('sons').put({ id: s.id, f: file })).catch(async () => { const o8 = await file.arrayBuffer(); await ecrire('sons', t => t.objectStore('sons').put({ id: s.id, o8, t: file.type })); }); sonVu.set(s.id, file); } catch { toast('La grille est gardée, mais pas le son : l’appareil n’a plus assez de place.'); }
        mem.delete(s.id); marque(s); S.oublier(s.id, s.u); averti = false; dire(s.id);
      } catch { mem.set(s.id, s); if (!averti) { averti = true; toast('L’appareil n’a plus de place. Tes corrections sont notées à part : exporte tes titres ou libère de l’espace.'); } }
      if (fondu) d.fondu?.(s); if (!quiet) d.parti?.(s);
    },
    del: async (id, quiet) => { if (!quiet) d.efface?.(id); mem.delete(id); sonVu.delete(id); S.oublier(id); await ecrire(['songs', 'sons'], t => { t.objectStore('songs').delete(id); t.objectStore('sons').delete(id); }).catch(() => {}); dire(id); },
    /* Journal : une ligne par titre */
    noter: s => { try { localStorage[J + s.id] = JSON.stringify({ u: Math.max(Date.now(), s.u || 0), j: project(s) }); } catch {} },
    oublier: (id, u) => { try { const x = JSON.parse(localStorage[J + id] || 'null'); if (x && (u == null || x.u <= u)) localStorage.removeItem(J + id); } catch {} },
    rejouer: async () => { let L = []; try { const v = JSON.parse(localStorage.npjournal || 'null'); if (v?.id) { localStorage[J + v.id] = JSON.stringify({ u: v.u, j: v.j }); localStorage.removeItem('npjournal'); } L = Object.keys(localStorage).filter(k => k.startsWith(J)); } catch { return; }
      for (const k of L) try { const id = k.slice(J.length), x = JSON.parse(localStorage[k]), A = await S.get(id), o = clean(JSON.parse(x.j)); if (!A || x.u > (A.u || 0)) await S.put(A ? Object.assign(A, o, { id, at: A.at }) : { ...o, id, at: x.u }); else localStorage.removeItem(k); } catch {} },
    listes: { all: async () => (await lire('listes', t => t.objectStore('listes').getAll()).catch(() => null) || []).filter(l => l && Array.isArray(l.items)).sort((a, b) => (b.u || 0) - (a.u || 0)), get: id => lire('listes', t => t.objectStore('listes').get(id)).catch(() => null),
      /* Lecture, changement et écriture dans une seule transaction : ni un autre onglet ni la synchronisation ne peuvent s'intercaler. f change la liste sur place, ou rend false pour ne rien faire. */
      modifier: async (id, f) => { let r = null; await ecrire('listes', t => { const o = t.objectStore('listes'), q = o.get(id); q.onsuccess = () => { const l = q.result; if (!l || f(l) === false) return; l.u = Math.max(Date.now(), (l.u || 0) + 1); o.put(l); r = l; }; }); if (r) { d.listePartie?.(r); dire(id); } return r; },
      /* Version venue d'ailleurs : f(liste d'ici ou undefined) rend {l, renvoi}, ou null pour ne rien faire */
      fondre: async (id, f) => { let r = null; await ecrire('listes', t => { const o = t.objectStore('listes'), q = o.get(id); q.onsuccess = () => { r = f(q.result); if (r) { if (r.renvoi) r.l.u = Math.max(Date.now(), (r.l.u || 0) + 1); o.put(r.l); } }; }).catch(() => { r = null; }); if (r) { if (r.renvoi) d.listePartie?.(r.l); dire(id); } return r; },
      put: async (l, quiet) => { if (!quiet) l.u = Math.max(Date.now(), (l.u || 0) + 1); try { await ecrire('listes', t => t.objectStore('listes').put(l)); } catch { toast('La liste n’a pas pu être gardée : plus de place sur l’appareil.'); } if (!quiet) d.listePartie?.(l); dire(l.id); }, del: async (id, quiet) => { if (!quiet) d.listeEffacee?.(id); await ecrire('listes', t => t.objectStore('listes').delete(id)).catch(() => {}); dire(id); } }
  };
  return S;
};
