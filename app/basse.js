/* NpBeat, lignes de basse jouables : 4 ou 5 cordes, quatre niveaux. Fonctions pures. Tests : node test/basse.test.js
   La ligne respecte trois limites physiques : quatre cases sous la main, un saut de position rare, assez de temps pour l'atteindre.
   Elle ne connaît pas la mélodie : au-delà du niveau 2 c'est une proposition à essayer, pas une vérité. */
const NpBasse = (() => {
  const H = typeof NpHarmonie !== 'undefined' ? NpHarmonie : require('./harmonie.js'), { mod, Q, GAMME } = H;
  const NIVEAUX = ['Fondamentales', 'Avec la quinte', 'Approches', 'Ligne marchée'], CORDES = { 4: [28, 33, 38, 43], 5: [23, 28, 33, 38, 43] }, NOMS = { 4: ['Mi', 'La', 'Ré', 'Sol'], 5: ['Si', 'Mi', 'La', 'Ré', 'Sol'] }, CASES = 14;
  const positions = (m, n) => CORDES[n].map((o, s) => ({ s, f: m - o })).filter(p => p.f >= 0 && p.f <= CASES);

  /* Notes voulues, en hauteurs MIDI, avant de choisir où les jouer.
     suites : [[k, z, accord, passage]…] en demi-temps ; mesure en demi-temps ; pas = cases par temps (2, ou 6 en mesure composée) */
  function notes(suites, tons, mesure, pas, niveau, cordes) {
    const bas = CORDES[cordes][0], O = []; let prec = null;
    const place = (pc, pres) => { const c = []; for (let m = bas + mod(pc - bas); m <= 50; m += 12) c.push(m); return c.sort((a, b) => Math.abs(a - pres) - Math.abs(b - pres) || a - b)[0]; };
    suites.forEach(([k, z, c, passage], i) => {
      if (!c) return; const t = H.tonA(tons, k), R = mod(c.b ?? c.r), suiv = suites.slice(i + 1).find(x => x[2]), n = suiv && suiv[0] === z ? suiv[2] : null, N = n && mod(n.b ?? n.r), L = z - k, sc = GAMME[t.m ? 1 : 0].map(v => mod(v + t.r));
      /* La cinquième corde sert quand la fondamentale grave est sous le Mi, et seulement si l'accord dure : trop court, elle brouille */
      let base = place(R, prec ?? (cordes === 5 && L >= mesure ? 30 : 34)); if (cordes === 5 && L >= mesure && niveau && base >= 35 && base - 12 >= 23 && base - 12 <= 27 && (prec ?? 34) <= 36) base -= 12;
      const M = [[k, base, 'fondamentale']], put = (q, pc, role, pres = M.at(-1)[1]) => { const m = place(pc, pres); if (q > k && q < z) M.push([q, m, role]); };
      if (c.b != null && c.b !== c.r) M[0][2] = 'basse écrite';
      if (niveau >= 1 && !passage && c.b == null) { const q5 = (Q[c.q] || Q['']).find(v => v === 7 || v === 6 || v === 8), demi = mesure / 2; for (let q = k + demi; q < z; q += demi) { if ((q - k) % mesure === 0) put(q, R, 'fondamentale', base); else if (!(niveau >= 2 && N != null && q >= z - pas)) put(q, mod(c.r + q5), 'quinte', base); } }
      else if (niveau >= 1) for (let q = k + mesure; q < z; q += mesure) put(q, R, M[0][2], base);
      if (niveau >= 2 && N != null && N !== R && L >= 2 * pas && !passage) { const q = z - pas, but = place(N, M.at(-1)[1]), d = but > base ? -1 : 1, dia = [1, 2].map(v => but + d * v).find(m => sc.includes(mod(m))), chr = but + d, m = niveau === 2 && dia != null && L < mesure ? dia : chr;
        const i0 = M.findIndex(x => x[0] === q); if (i0 > 0) M.splice(i0, 1); if (mod(m) !== R) M.push([q, m, sc.includes(mod(m)) ? 'note du ton vers la suite' : 'approche d’un demi-ton']);
        if (niveau >= 3 && L >= 4 * pas) { const pcs = (Q[c.q] || Q['']).map(v => mod(c.r + v)); for (let j = 1, q2 = z - 3 * pas; q2 < z - pas; q2 += pas, j++) { if (M.some(x => x[0] === q2) && (q2 - k) % mesure === 0) continue; const a = base + (m - base) * j / 3, cand = [...pcs, ...sc].map(p => place(p, a)).filter(x => Math.abs(x - M.at(-1)[1]) <= 7).sort((x, y) => (Math.abs(x - a) + (pcs.includes(mod(x)) ? 0 : 1)) - (Math.abs(y - a) + (pcs.includes(mod(y)) ? 0 : 1)))[0]; if (cand == null) continue; const w = M.findIndex(x => x[0] === q2); if (w > 0) M.splice(w, 1); if (q2 > k) M.push([q2, cand, pcs.includes(mod(cand)) ? 'note de l’accord' : 'note de passage']); } } }
      M.sort((a, b) => a[0] - b[0]); for (const x of M) O.push({ k: x[0], m: x[1], role: x[2], c: i }); prec = M.at(-1)[1]; O.at(-1).z = z;
    });
    O.forEach((x, i) => x.z = Math.min(O[i + 1]?.k ?? x.z ?? x.k + pas, x.z ?? 1e9)); return O;
  }

  /* Doigté : pour chaque note, la corde et la case qui bougent le moins la main. duree(k, z) en secondes. */
  function doigte(L, cordes, duree) {
    if (!L.length) return L; const P = L.map(n => positions(n.m, cordes)); let sc = P[0].map(p => p.f * .06 + (p.f > 7 ? .5 : 0)), main = P[0].map(p => p.f ? p.f : 3); const bk = [];
    for (let i = 1; i < L.length; i++) { const T = duree(L[i - 1].k, L[i].k), ns = [], nm = [], b = []; for (const p of P[i]) { let best = 1e9, q = 0, mm = 0; P[i - 1].forEach((o, j) => { const h = main[j], dans = !p.f || p.f >= h - 1 && p.f <= h + 3, saut = dans ? 0 : Math.abs(p.f - h), c = sc[j] + saut * .35 + (saut > 2 && T < .25 ? 6 : 0) + Math.abs(p.s - o.s) * .15 + (Math.abs(p.s - o.s) > 2 ? .6 : 0) + p.f * .03; if (c < best) { best = c; q = j; mm = dans ? h : Math.max(1, p.f < h ? p.f : p.f - 2); } }); ns.push(best); nm.push(mm); b.push(q); } sc = ns; main = nm; bk.push(b); }
    let j = sc.indexOf(Math.min(...sc)); for (let i = L.length - 1; i >= 0; i--) { L[i].s = P[i][j].s; L[i].f = P[i][j].f; if (i) j = bk[i - 1][j]; } return L;
  }
  const ligne = (suites, tons, o) => doigte(notes(suites, tons, o.mesure, o.pas, o.niveau, o.cordes), o.cordes, o.duree || (() => .5));

  /* Tablature texte d'une mesure : une colonne par demi-temps */
  function tablature(L, a, z, cordes) { const N = NOMS[cordes], w = z - a > 8 ? 2 : 3; return N.map((nom, s) => ({ nom, s })).reverse().map(({ nom, s }) => { let t = nom.padEnd(3) + '|'; for (let k = a; k < z; k++) { const n = L.find(x => x.k === k && x.s === s); t += (n ? String(n.f) : '').padEnd(w, '-'); } return t + '|'; }).join('\n'); }
  return { NIVEAUX, NOMS, CORDES, ligne, tablature, positions };
})();
if (typeof module !== 'undefined') module.exports = NpBasse;
