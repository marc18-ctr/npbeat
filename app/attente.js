/* NpBeat, attente : les fichiers audio reçus mais pas encore analysés, gardés dans une petite base à part (npbeat-attente).
   - Fermer l'application pendant l'analyse ne perd rien : les fichiers restants reprennent à l'ouverture suivante.
   - Le partage depuis Android (pwa/partage.js, dans le service worker) range ici ce qu'il reçoit : même base, même forme.
   - Une fiche est effacée dès que son chant est prêt. Rien d'autre n'est gardé ici.
   Fiche : { id, nom, type, f (Blob), at, etat: 'recu' (à confirmer) | 'attente' (accepté) | 'echec', l, n (ligne d'un programme), essais, r (raison) }
   Tests : node test/unit/attente.test.js */
const NpAttente = (() => {
  const BASE = 'npbeat-attente', MAX = 40, OCTETS = 1.2e9;
  let dbp = null; const mem = new Map();
  const ouvrir = () => dbp ??= new Promise(r => { try { const q = indexedDB.open(BASE, 1); q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains('f')) q.result.createObjectStore('f', { keyPath: 'id' }); if (!q.result.objectStoreNames.contains('t')) q.result.createObjectStore('t', { keyPath: 'id' }); }; q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); dbp = null; }; r(q.result); }; q.onerror = () => r(null); } catch { r(null); } });
  const faire = async (T, mode, f) => { const b = await ouvrir(); if (!b) throw new Error('base'); return new Promise((r, j) => { const t = b.transaction(T, mode), q = f(t); t.oncomplete = () => r(q?.result); t.onerror = t.onabort = () => j(t.error || new Error('refus')); }); };
  let k = 0; const neuf = () => 'f' + Date.now().toString(36) + (k++).toString(36) + Math.random().toString(36).slice(2, 6);
  /* Rend la fiche. Si l'appareil manque de place, le fichier est quand même analysé, mais il ne survivra pas à une fermeture (dur: false). */
  async function ajouter(f, o = {}) {
    const x = { id: neuf(), nom: String(f.name || 'Sans titre').slice(0, 160), type: String(f.type || '').slice(0, 60), at: Date.now(), etat: 'attente', essais: 0, ...o };
    try { await faire(['f'], 'readwrite', t => t.objectStore('f').put({ ...x, f: f.slice(0, f.size, f.type) })); return { ...x, dur: true }; } catch {}
    /* Safari en navigation privée refuse les fichiers dans la base, mais accepte leurs octets */
    try { const o8 = await f.arrayBuffer(); await faire(['f'], 'readwrite', t => t.objectStore('f').put({ ...x, o8 })); return { ...x, dur: true }; } catch { mem.set(x.id, f); return { ...x, dur: false }; }
  }
  const tout = async () => { try { return (await faire(['f'], 'readonly', t => t.objectStore('f').getAll())).map(x => x?.o8 instanceof ArrayBuffer ? { ...x, f: new Blob([x.o8], { type: x.type }) } : x).filter(x => x?.f instanceof Blob).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)); } catch { return []; } };
  const changer = async (id, o) => { try { const b = await ouvrir(); await new Promise((r, j) => { const t = b.transaction(['f'], 'readwrite'), s = t.objectStore('f'), q = s.get(id); q.onsuccess = () => { if (q.result) s.put({ ...q.result, ...o }); }; t.oncomplete = r; t.onerror = t.onabort = () => j(t.error); }); } catch {} };
  const oter = async id => { mem.delete(id); try { await faire(['f'], 'readwrite', t => t.objectStore('f').delete(id)); } catch {} };
  const vider = async () => { mem.clear(); try { await faire(['f', 't'], 'readwrite', t => { t.objectStore('f').clear(); t.objectStore('t').clear(); }); } catch {} };
  /* Texte ou lien partagé depuis une autre application : lu une fois, puis effacé */
  const texte = async () => { try { const L = await faire(['t'], 'readonly', t => t.objectStore('t').getAll()); if (L.length) await faire(['t'], 'readwrite', t => t.objectStore('t').clear()); return L.map(x => [x.titre, x.texte, x.url].filter(v => typeof v === 'string' && v).join('\n')).join('\n').slice(0, 20000).trim(); } catch { return ''; } };

  /* ---- Reconnaître à quel chant d'un programme appartient un fichier ----
     « 03 - Way Maker (Official Video) [mp3].mp3 » et « Way maker, Sinach » : on compare les mots, sans accents ni habillage. */
  const VIDE = new Set(['official', 'officiel', 'video', 'audio', 'lyrics', 'lyric', 'paroles', 'live', 'clip', 'music', 'mp3', 'hd', 'hq', '4k', 'feat', 'ft', 'the', 'le', 'la', 'les', 'de', 'du', 'des', 'et', 'and', 'by', 'par', 'version', 'cover', 'instrumental', 'karaoke']);
  const mots = t => { const brut = String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\.(mp3|m4a|wav|ogg|flac|opus|aac|mp4|webm)$/, '').replace(/^\s*\d{1,2}\s*[-_.)]\s*/, '').split(/[^a-z0-9]+/).filter(Boolean), bons = brut.filter(m => !VIDE.has(m) && (m.length > 1 || /\d/.test(m))); return [...new Set(bons.length ? bons : brut)]; };
  const proche = (a, b) => { if (a === b) return 1; const [c, l] = a.length < b.length ? [a, b] : [b, a]; return c.length >= 4 && l.startsWith(c) ? .85 : 0; };
  /* Entre 0 et 1. Les mots du chant comptent plus que ceux du fichier, qui porte souvent le nom de l'artiste en plus. */
  function score(fichier, chant) { const F = mots(fichier), C = mots(chant); if (!F.length || !C.length) return 0; const p = m => Math.min(m.length, 8), tot = C.reduce((s, m) => s + p(m), 0), vu = C.reduce((s, m) => s + p(m) * Math.max(0, ...F.map(f => proche(m, f))), 0), r = vu / tot, inv = F.reduce((s, m) => s + p(m) * Math.max(0, ...C.map(c => proche(m, c))), 0) / F.reduce((s, m) => s + p(m), 0); return r < .6 ? r / 2 : .7 * r + .3 * inv; }
  /* noms : fichiers ; lignes : [{ n, t }]. Rend un tableau : la ligne n de chaque fichier, ou null s'il y a un doute. Une ligne ne sert qu'une fois. */
  function rapprocher(noms, lignes) {
    const S = noms.flatMap((f, i) => lignes.map(l => ({ i, n: l.n, s: score(f, l.t) }))), o = noms.map(() => null), pris = new Set();
    for (const c of S.filter(c => c.s >= .62).sort((a, b) => b.s - a.s)) { if (o[c.i] != null || pris.has(c.n)) continue; const rival = S.some(x => x.i === c.i && x.n !== c.n && !pris.has(x.n) && x.s > c.s - .08); if (rival) continue; o[c.i] = c.n; pris.add(c.n); }
    return o;
  }
  return { MAX, OCTETS, ajouter, tout, changer, oter, vider, texte, enMemoire: id => mem.get(id), mots, score, rapprocher };
})();
if (typeof module !== 'undefined') module.exports = NpAttente;
