/* NpBeat, données d'un chant : fusion de deux versions et versions précédentes.
   Fonctions pures, sans page ni réseau : testées dans Node par test/fusion.test.js.
   Une version est le texte produit par project() dans app.js. */
const NpData = (() => {
  const S = v => JSON.stringify(v ?? null);
  const lire = j => { const o = typeof j === 'string' ? JSON.parse(j) : j, c = o.slots.split(';'), r = {}; for (const x of (o.roles || '').split(';')) { const [k, p] = x.split('.'); if (p != null) r[k] = p; } return { ...o, cases: c.map((x, k) => r[k] != null ? x + '|' + r[k] : x) }; };
  const ecrire = o => { const { cases, roles, ...q } = o, R = []; q.slots = cases.map((x, k) => { const [c, p] = x.split('|'); if (p != null) R.push(k + '.' + p); return c; }).join(';'); if (R.length) q.roles = R.join(';'); return JSON.stringify(q); };
  /* Tout ce qui dépend des temps détectés : une nouvelle analyse remplace ce bloc entier */
  const trame = o => S([o.beats, o.meter, o.phase]);
  const contenu = o => S([o.title, o.yt, o.dur, o.beats, o.meter, o.phase, o.key, o.sections, o.lyrics, o.pitch, o.speed, o.cases, o.tons, o.cmp, ...(o.vu ? [o.vu] : []), ...(o.fav ? ['fav'] : [])]);
  const pareil = (a, b) => { try { return contenu(lire(a)) === contenu(lire(b)); } catch { return false; } };

  /* Fusion à trois : base = dernière version commune, a = ici, b = l'autre appareil.
     Chaque champ, chaque partie et chaque demi-temps suit le côté qui l'a changé. Si les deux l'ont changé, la version la plus récente (recent = 'a' ou 'b') l'emporte. */
  function fusion(base, a, b, recent) {
    const O = lire(base), A = lire(a), B = lire(b), W = recent === 'a' ? A : B; let conflits = 0;
    const choix = (o, x, y, w) => { o = S(o); const sx = S(x), sy = S(y); if (sx === sy || sy === o) return x; if (sx === o) return y; conflits++; return w; };
    const R = { ...W }; for (const k of ['title', 'pitch', 'speed', 'key', 'lyrics', 'tons', 'cmp', 'vu', 'fav']) R[k] = choix(O[k], A[k], B[k], W[k]);
    const to = trame(O), ta = trame(A), tb = trame(B);
    if (ta === tb) {
      const P = {}; for (const k of new Set([...Object.keys(O.sections || {}), ...Object.keys(A.sections || {}), ...Object.keys(B.sections || {})])) { const v = choix(O.sections?.[k], A.sections?.[k], B.sections?.[k], W.sections?.[k]); if (v != null) P[k] = v; } R.sections = P;
      R.cases = ta === to && O.cases.length === A.cases.length ? A.cases.map((x, k) => choix(O.cases[k], x, B.cases[k], W.cases[k])) : W.cases; if (ta !== to && S(A.cases) !== S(B.cases)) conflits++;
    } else { const T = tb === to ? A : ta === to ? B : W; if (ta !== to && tb !== to) conflits++; else { const N = T === A ? B : A; if (S(N.cases) !== S(O.cases)) conflits++; } for (const k of ['beats', 'meter', 'phase', 'cases', 'sections', 'dur', 'cf', 'al', 'key', 'tons', 'cmp', 'tp', 'acd']) R[k] = T[k]; }
    return { j: ecrire(R), conflits };
  }

  /* Versions précédentes : gardées sur l'appareil avant tout remplacement, les plus récentes d'abord */
  const MAX = 12;
  const garder = (hist, j, pourquoi, t) => { hist = Array.isArray(hist) ? hist : []; if (hist.some(x => pareil(x.j, j))) return hist; return [{ t, w: pourquoi, j }, ...hist].slice(0, MAX); };

  /* Nouvelle analyse du même chant : les noms de parties suivent le temps, au début de mesure le plus proche */
  function parties(sections, avant, r) { const o = {}; for (const [k, v] of Object.entries(sections || {})) { const t = avant[k]; if (t == null) continue; let m = r.phase % r.meter; for (let q = m; q < r.beats.length; q += r.meter) if (Math.abs(r.beats[q] - t) < Math.abs(r.beats[m] - t)) m = q; o[m] = v; } return o; }

  /* Listes de culte : un titre peut être ôté ou déplacé sur un appareil et annoté sur l'autre. La plus récente donne l'ordre, les titres ajoutés de l'autre côté restent, les notes vides sont complétées. */
  /* Deux versions d'une même liste de culte. Ligne par ligne, puis l'ordre : celui qui a changé depuis la base l'emporte, le plus récent si les deux ont changé.
     Sans base commune, rien n'est supprimé : on garde toutes les lignes, et une consigne plutôt qu'un vide. */
  const CHAMPS = ['ton', 'note', 'id', 'v', 't', 'rub', 'deb'];
  function fusionListe(base, a, b) {
    const w = (a.u || 0) >= (b.u || 0) ? a : b, x = w === a ? b : a, cle = l => new Map(((l && l.items) || []).map(i => [i.n, i])), B = cle(base), W = cle(w), X = cle(x), sans = !base; let it = [];
    for (const i of w.items) { const o = B.get(i.n), y = X.get(i.n); if (o && !y && S(o) === S(i)) continue; if (!y) { it.push(i); continue; } const r = { ...i }; if (o) { for (const k of CHAMPS) if (S(i[k]) === S(o[k])) r[k] = y[k]; } else for (const k of CHAMPS) if (i[k] == null || i[k] === '') r[k] = y[k]; it.push(r); }
    const seq = l => l.items.map(i => i.n).filter(n => B.has(n) && W.has(n) && X.has(n)).join('|'), perd = [];
    for (const y of x.items) if (!W.has(y.n) && (sans || S(B.get(y.n)) !== S(y))) perd.push(y);
    const place = (L, ref, y) => { const k = ref.findIndex(i => i.n === y.n); let j = -1; for (let q = k - 1; q >= 0 && j < 0; q--) j = L.findIndex(i => i.n === ref[q].n); L.splice(j + 1, 0, y); };
    if (!sans && seq(w) === seq(base) && seq(x) !== seq(base)) { const G = new Map(it.map(i => [i.n, i])), L = x.items.filter(i => G.has(i.n)).map(i => G.get(i.n)); for (const i of it) if (!X.has(i.n)) place(L, w.items, i); it = L; }
    for (const y of perd) place(it, x.items, y);
    const r = { ...w, items: it }; if (!sans) for (const k of ['nom', 'date', 'info']) if (S(w[k]) === S(base[k])) r[k] = x[k]; return r;
  }
  return { fusion, fusionListe, garder, pareil, parties, MAX };
})();
if (typeof module !== 'undefined') module.exports = NpData;
