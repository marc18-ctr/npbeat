/* NpBeat, lecture harmonique : tons au fil du chant, fonction de chaque accord, cadences.
   Fonctions pures, sans page ni son. Tests : node test/harmonie.test.js
   Règle suivie partout : dire ce que l'accord fait, proposer l'autre lecture quand elle existe, ne rien affirmer si l'accord lui-même est douteux.
   Un accord : {r, q, b} (fondamentale 0-11, type, basse). Un ton : {k, r, m} (case de départ, tonique, 1 si mineur). */
const NpHarmonie = (() => {
  const mod = (a, n = 12) => ((a % n) + n) % n, DEG = ['1', '2♭', '2', '3♭', '3', '4', '5♭', '5', '6♭', '6', '7♭', '7'];
  const Q = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus4: [0, 5, 7], dim: [0, 3, 6], sus2: [0, 2, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 2, 4, 7], 9: [0, 2, 4, 7, 10], m9: [0, 2, 3, 7, 10], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], aug: [0, 4, 8] };
  const genre = q => { const c = Q[q] || Q['']; return c.includes(3) && !c.includes(4) ? (c.includes(6) ? 'dim' : 'min') : c.includes(4) ? 'maj' : 'sus'; }, sept = q => !!Q[q]?.includes(4) && !!Q[q]?.includes(10);
  const GAMME = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]], DIA = [{ 0: 'maj', 2: 'min', 4: 'min', 5: 'maj', 7: 'maj', 9: 'min', 11: 'dim' }, { 0: 'min', 2: 'dim', 3: 'maj', 5: 'min', 7: 'min', 8: 'maj', 10: 'maj' }];

  /* Ton en vigueur à la case k */
  const tonA = (tons, k) => { let o = tons[0]; for (const t of tons) if (t.k <= k) o = t; return o; };
  /* Range les tons : triés, le premier à 0, pas deux fois le même de suite */
  const ranger = (tons, n) => { const L = tons.filter(t => t && t.k >= 0 && (n == null || t.k < n)).sort((a, b) => a.k - b.k), o = []; for (const t of L) { const p = o.at(-1); if (p && p.k === t.k) o.pop(); const d = o.at(-1); if (d && d.r === t.r && !!d.m === !!t.m) continue; o.push({ k: t.k | 0, r: mod(t.r), m: t.m ? 1 : 0 }); } if (o.length) o[0].k = 0; return o; };
  /* Relatif majeur d'un ton mineur : mêmes notes, tonique un ton et demi plus haut */
  const majeur = t => t.m ? { ...t, r: mod(t.r + 3), m: 0 } : t;
  const nomChangement = (a, b) => { const d = mod(b.r - a.r); if (!a.m && b.m && d === 9 || a.m && !b.m && d === 3) return 'relatif ' + (b.m ? 'mineur' : 'majeur') + ', mêmes notes'; if (d === 0) return b.m ? 'même tonique, en mineur' : 'même tonique, en majeur'; return { 1: 'un demi-ton plus haut', 2: 'un ton plus haut', 3: 'un ton et demi plus haut', 4: 'deux tons plus haut', 5: 'une quarte plus haut', 7: 'une quinte plus haut', 10: 'un ton plus bas', 11: 'un demi-ton plus bas' }[d] || d + ' demi-tons plus haut'; };

  /* Fonction de l'accord c dans le ton t, sachant l'accord d'avant et d'après.
     Rend {nom, dit, autre, sur} : sur = 2 (la suite le confirme), 1 (plausible), 0 (non classé). */
  function fonction(c, t, avant, apres) {
    if (!c) return null; const d = mod(c.r - t.r), g = genre(c.q), n = apres && mod(apres.r - c.r), T = DIA[t.m ? 1 : 0], dia = T[d] === g || g === 'sus' && T[d], cible = apres && DEG[mod(apres.r - t.r)] + (genre(apres.q) === 'min' ? 'm' : '');
    const dom = (g === 'maj' || g === 'sus') && (d === 7 || t.m && d === 7), quint = g === 'maj' && n === 5;
    if (g === 'dim') { if (n === 1) return { nom: 'accord de passage', dit: `Sa fondamentale monte d’un demi-ton vers le ${cible}.`, autre: `Remplace le 5 du ${cible}.`, sur: 2 }; if (T[d] === 'dim') return { nom: 'tension', dit: `Accord du ${DEG[d]}, il appelle ${t.m ? 'le 5' : 'le 1'}.`, sur: 1 }; return { nom: 'accord diminué', dit: 'Quatre notes à égale distance : il peut mener à plusieurs accords.', autre: apres ? `Ici il va vers le ${cible}.` : '', sur: 0 }; }
    if (dom && !(sept(c.q) && d !== 7)) { if (apres && mod(apres.r - t.r) === 0) return { nom: 'tension qui se résout', dit: 'Le 5 mène au 1.', sur: 2 }; if (apres && (!t.m && mod(apres.r - t.r) === 9 || t.m && mod(apres.r - t.r) === 8)) return { nom: 'tension détournée', dit: `Le 5 évite le 1 et tombe sur le ${cible}.`, sur: 2 }; return { nom: 'tension', dit: 'Le 5 prépare un retour au 1.', sur: 1 }; }
    if (quint && !(dia && !sept(c.q)) && mod(apres.r - t.r) !== 0) return { nom: `5 du ${cible}`, dit: `Dominante secondaire : il se comporte comme un 5 qui résout sur le ${cible}.`, sur: 2 };
    if (sept(c.q) && n === 11) return { nom: 'substitution tritonique', dit: `Il descend d’un demi-ton vers le ${cible}, à la place du 5 du ${cible}.`, sur: 2 };
    if (d === 0 && sept(c.q)) return { nom: 'couleur blues', dit: 'Le 1 avec sa septième mineure, courant en gospel.', autre: 'Ou 5 du 4, s’il mène au 4.', sur: 1 };
    if (dia) { const nom = t.m ? { 0: 'repos', 3: 'repos clair', 5: 'départ', 7: 'tension douce', 8: 'départ', 10: 'vers le 3♭' }[d] : { 0: 'repos', 2: 'préparation du 5', 4: 'repos voilé', 5: 'départ', 9: 'repos sombre' }[d]; const dit = t.m ? { 0: 'La maison du chant.', 3: 'Le relatif majeur : même gamme, lumière différente.', 5: 'On quitte la maison.', 7: 'Le 5 mineur tire moins vers le 1 qu’un 5 majeur.', 8: 'Ouvre la phrase, souvent avant le 7♭ ou le 5.', 10: 'Pousse vers le 3♭ ou revient au 1.' }[d] : { 0: 'La maison du chant.', 2: 'Prépare le 5.', 4: 'Remplace souvent le 1, avec deux notes en commun.', 5: 'On quitte la maison.', 9: 'Le relatif mineur : même gamme, couleur plus sombre.' }[d]; return { nom, dit, sur: 1 }; }
    if (!t.m && (DIA[1][d] === g || d === 7 && g === 'min' || d === 5 && g === 'min')) return { nom: 'emprunt au mineur', dit: `Le ${DEG[d]}${g === 'min' ? 'm' : ''} vient du ton mineur de même tonique.`, autre: d === 7 ? 'Ou 2 du 4, s’il mène au 1 septième puis au 4.' : d === 10 ? 'Ou 4 du 4, fréquent en gospel.' : '', sur: 1 };
    if (t.m && DIA[0][d] === g) return { nom: 'emprunt au majeur', dit: `Le ${DEG[d]} vient du ton majeur de même tonique.`, sur: 1 };
    if (g === 'maj') { const x = DEG[mod(c.r + 5 - t.r)]; return { nom: `peut-être 5 du ${x}`, dit: `Majeur hors du ton. Il appelle le ${x}, mais la suite ne le confirme pas.`, autre: 'Couleur passagère, ou accord à revérifier.', sur: 0 }; }
    return { nom: 'hors du ton', dit: 'Cet accord n’appartient pas au ton en cours.', autre: 'Passage chromatique, changement de ton non repéré, ou accord à revérifier.', sur: 0 };
  }

  /* Cadences : l'accord d'arrivée tombe au début d'une mesure et dure au moins une demi-mesure.
     suites : [[k, z, accord]…] ; debut(k) vrai si la case ouvre une mesure ; fin(k) vrai si la case ferme une phrase (partie, ou groupe de 4 mesures) */
  function cadences(suites, tons, mesure, debut, fin) {
    const o = []; for (let i = 1; i < suites.length; i++) { const [k, z, c] = suites[i], p = suites[i - 1][2]; if (!c || !p || c.r === p.r || !debut(k) || z - k < mesure) continue; const t = tonA(tons, k); if (tonA(tons, suites[i - 1][0]) !== t) continue; const a = mod(p.r - t.r), b = mod(c.r - t.r), G = genre(p.q), H = genre(c.q), bas = c.b == null || c.b === c.r, bp = p.b == null || p.b === p.r;
      if (b === 0 && (H === 'min') === !!t.m) { if (a === 7 && G !== 'min') o.push({ k, nom: bas && bp ? 'parfaite' : 'imparfaite', de: '5', a: '1' }); else if (a === 5) o.push({ k, nom: 'plagale', de: G === 'min' ? '4m' : '4', a: '1' }); }
      else if (a === 7 && G !== 'min' && b === (t.m ? 8 : 9)) o.push({ k, nom: 'rompue', de: '5', a: t.m ? '6♭' : '6m' }); else if (b === 7 && H !== 'min' && fin(z)) o.push({ k, nom: 'suspendue', de: DEG[a], a: '5' }); }
    return o;
  }
  return { tonA, ranger, majeur, nomChangement, fonction, cadences, genre, DEG, Q, GAMME, mod };
})();
if (typeof module !== 'undefined') module.exports = NpHarmonie;
