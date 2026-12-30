/* NpBeat, préparation : la file des fichiers à analyser.
   Plusieurs à la fois selon l'appareil, chaque titre apparaît dès qu'il est prêt, un fichier illisible n'arrête pas les autres.
   Les fichiers sont d'abord rangés dans NpAttente : fermer l'application, un appel ou une panne de batterie ne font rien perdre.
   Essais : node test/taches.js, node test/nav/reprise.js */
const NpPreparation = d => {
  const { $, esc, CORDE, toast } = d; let lot = null, veille = null;
  /* Un cœur reste libre pour l'écran ; un téléphone modeste en fait un à la fois */
  const places = () => { const c = navigator.hardwareConcurrency || 2, m = navigator.deviceMemory || 4; return m < 4 || c < 4 ? 1 : c < 8 || m < 8 ? 2 : 3; };
  const court = f => f.nom.replace(/\.[^.]+$/, '').slice(0, 60), finiLot = T => !T.p.size && (T.ok + T.non.length >= T.L.length || T.stop);
  const RAISON = { long: 'plus de 15 minutes', gros: 'trop gros', silence: 'aucun son', court: 'trop court' };
  /* L'écran ne s'éteint pas pendant le travail : sur téléphone, un écran éteint suspend les calculs */
  const garder = async oui => { try { if (oui && !veille && document.visibilityState === 'visible') { veille = 1; veille = await navigator.wakeLock?.request('screen') || null; veille?.addEventListener?.('release', () => { veille = null; }); if (veille && (!lot || finiLot(lot))) { veille.release(); veille = null; } } else if (!oui && veille?.release) { veille.release(); veille = null; } } catch { veille = null; } };
  document.addEventListener('visibilitychange', () => { if (lot && !finiLot(lot)) garder(true); });

  function vu() {
    const e = $('lot'); e.hidden = !lot; if (!lot) return; const T = lot, n = T.L.length, fait = T.ok + T.non.length, part = [...T.p.values()].reduce((a, b) => a + b, 0), fin = finiLot(T), mode = fin ? T.non.length ? 'non' : 'fin' : 'va';
    const t = fin ? (T.ok ? T.ok > 1 ? T.ok + ' titres prêts' : 'Le titre est prêt' : 'Aucun titre prêt') + (T.ok > 1 && T.duree ? ' en ' + (T.duree < 90 ? Math.max(1, Math.round(T.duree)) + ' s' : Math.round(T.duree / 60) + ' min') : '') + (T.non.length ? ', ' + T.non.length + (T.non.length > 1 ? ' non lus : ' : ' non lu : ') + T.non.map(x => court(x.f) + ' (' + x.r + ')').join(', ') : '') : T.stop ? 'Arrêt après les morceaux en cours' : `${fait} sur ${n} ${fait > 1 ? 'prêts' : 'prêt'}, ${[...T.p.keys()].map(court).join(', ')}`;
    if (e.dataset.mode !== mode || !e.firstChild) { e.dataset.mode = mode; e.dataset.fin = String(fin); e.innerHTML = `<p><span id="lott"></span><button class="btn" data-a="${fin ? 'lotfin' : 'lotstop'}">${fin ? 'Fermer' : 'Arrêter'}</button></p><div class="corde ${fin ? 'posee' : 'vibre'}">${CORDE}</div>`; }
    if ($('lott').textContent !== t) $('lott').textContent = t; e.querySelector('.corde').style.setProperty('--p', Math.round((fait + part) / n * 100) + '%');
  }
  async function un(T) {
    while (T.i < T.L.length && !T.stop) {
      const x = T.L[T.i++]; T.p.set(x, .02); vu();
      try {
        const f = x.f || NpAttente.enMemoire(x.id); if (!f) throw new Error('perdu');
        if (x.dur) await NpAttente.changer(x.id, { essais: (x.essais || 0) + 1 });
        const s = await d.unFichier(f, p => { T.p.set(x, p); if (lot === T) vu(); }, x.t); if (x.l && s) await d.relier({ l: x.l, n: x.n }, s.id);
        T.ok++; await NpAttente.oter(x.id);
      } catch (e) { T.non.push({ f: x, r: RAISON[e?.message] || 'format non reconnu' }); await NpAttente.oter(x.id); }
      T.p.delete(x); if (lot === T) vu(); d.maj();
    }
  }
  /* X : fiches { nom, f, l?, n?, t? } déjà rangées ou non */
  async function lancer(X) {
    if (!X.length) return; const prets = X.map(x => x.id ? x : { ...x, id: null });
    if (lot && !finiLot(lot)) { lot.L.push(...prets); lot.stop = 0; vu(); await ranger(prets); while (lot.actifs < places() && lot.i < lot.L.length) ouvrier(lot); return; }
    const T = lot = { t0: performance.now(), L: prets, i: 0, ok: 0, non: [], p: new Map(), stop: 0, actifs: 0 }; vu(); garder(true); T.fin = new Promise(r => { T.clos = r; });
    /* Ranger d'abord : quelques dizaines de millisecondes par fichier, contre plusieurs secondes d'analyse */
    await ranger(prets); if (T.stop) return clore(T); for (let i = 0; i < Math.min(places(), T.L.length); i++) ouvrier(T); return T.fin;
  }
  const ranger = async X => { for (const x of X) if (x.id) { if (x.l) await NpAttente.changer(x.id, { l: x.l, n: x.n, t: x.t }); } else Object.assign(x, await NpAttente.ajouter(x.f, { nom: x.nom, l: x.l, n: x.n, t: x.t })); };
  const clore = T => { T.duree = (performance.now() - T.t0) / 1000; vu(); garder(false); d.fini(T); T.clos(); };
  const ouvrier = T => { T.actifs++; un(T).finally(() => { T.actifs--; if (!T.actifs && finiLot(T)) clore(T); }); };
  const fiche = f => ({ nom: f.name || 'Sans titre', f });

  /* À l'ouverture : ce qui restait à faire reprend tout seul. Un fichier qui a fermé l'application deux fois n'est plus relancé. */
  async function reprendre() {
    const A = await NpAttente.tout(), rate = A.filter(x => x.etat === 'attente' && x.essais >= 2), L = A.filter(x => x.etat === 'attente' && x.essais < 2), recus = A.filter(x => x.etat === 'recu');
    for (const x of rate) await NpAttente.oter(x.id); if (rate.length) toast((rate.length > 1 ? rate.length + ' fichiers ont été laissés' : '« ' + court(rate[0]) + ' » a été laissé') + ' de côté : l’analyse s’est arrêtée deux fois dessus.');
    if (L.length) { if (!rate.length) toast('La préparation reprend où elle s’était arrêtée.'); lancer(L.map(x => ({ ...x, dur: true }))); } return recus;
  }
  return { lancer, reprendre, fiche, vu, places, enCours: () => lot && !finiLot(lot) ? { n: lot.L.length, ok: lot.ok, p: (lot.ok + lot.non.length + [...lot.p.values()].reduce((a, b) => a + b, 0)) / lot.L.length, lignes: new Map(lot.L.filter(x => x.l).map(x => [x.l + '|' + x.n, lot.p.get(x) ?? (lot.L.indexOf(x) < lot.i ? 1 : 0)])) } : null,
    stop: async () => { if (!lot) return; lot.stop = 1; vu(); for (const x of lot.L.slice(lot.i)) if (x.id) await NpAttente.oter(x.id); }, fermer: () => { lot = null; $('lot').hidden = true; } };
};
