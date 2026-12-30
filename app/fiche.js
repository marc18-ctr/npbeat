/* NpBeat, fiche du chant : le même résultat, lu à trois niveaux. Essentiel (jouer tout de suite), Musicien (comprendre), Direction (préparer le groupe).
   Aucun calcul musical propre : tout vient de la grille affichée et de harmonie.js. Chaque information dit d'où elle vient :
   détecté (le moteur est sûr), estimé (à vérifier), suggéré (idée, pas entendue), validé (par le musicien). Le mot est toujours écrit, jamais une couleur seule.
   Tests : node test/unit/fiche.test.js, node test/nav/fiche.js */
const NpFiche = (() => {
  const mod = (a, n = 12) => ((a % n) + n) % n, pl = (n, m) => n + ' ' + m + (n > 1 ? 's' : ''), MOT = { ok: 'validé', sur: 'détecté', est: 'estimé', sug: 'suggéré' };
  const marque = e => `<em class="etq ${e}">${MOT[e]}</em>`;
  /* Part du temps où l'accord appartient au ton affiché : une mesure simple de la solidité du ton */
  function tenue(slots, tonA) { let n = 0, d = 0; slots.forEach((c, k) => { if (!c) return; n++; const t = tonA(k), g = NpHarmonie.GAMME[t.m ? 1 : 0], Q = NpHarmonie.Q[c.q] || [0]; if (Q.slice(0, 3).every(i => g.includes(mod(c.r + i - t.r)) || t.m && mod(c.r + i - t.r) === 11)) d++; }); return n ? d / n : 0; }
  /* s : le chant ; tonA(k) : ton à la case k. Rend l'état de chaque information. */
  function etats(s, tonA) {
    const vu = s.vu || '', t = tenue(s.slots, tonA), c = s.conf, n = { ok: 0, sur: 0, est: 0 }; s.slots.forEach((x, k) => { if (!x) return; const v = c ? c[k] : s.demo ? 102 : 70; n[v > 100 ? 'ok' : v >= 70 ? 'sur' : 'est']++; }); const tot = n.ok + n.sur + n.est || 1;
    return { ton: vu.includes('k') ? 'ok' : t >= .85 ? 'sur' : 'est', tenue: t, bpm: vu.includes('b') || s.main || s.demo ? 'ok' : s.tp?.[0]?.[2] >= 75 ? 'sur' : 'est', mes: vu.includes('m') || s.main || s.demo ? 'ok' : 'est', acc: { ok: n.ok / tot, sur: n.sur / tot, est: n.est / tot } };
  }
  /* Idées d'enrichissement, courantes en gospel africain et contemporain. Données comme des suggestions : le moteur ne les a pas entendues. R : [[début, fin, accord]] */
  function idees(R, tonA) {
    const o = [], vus = new Set(), dire = (id, k, x) => { if (vus.has(id)) return; vus.add(id); o.push({ k, ...x }); }, g = q => NpHarmonie.genre(q);
    for (let i = 0; i + 1 < R.length; i++) {
      const [a, z, c] = R[i], [b, , n] = R[i + 1]; if (!c || !n || z - a < 4) continue; const t = tonA(a), d = mod(c.r - t.r), e = mod(n.r - t.r), D = (x, q) => ({ r: mod(t.r + x), q });
      if (!t.m && d === 0 && e === 5 && g(c.q) === 'maj' && !/7|9/.test(c.q)) dire('14', b - 1, { avant: n, L: [D(0, '9')], dit: 'Le 1 devient 5 du 4 juste avant d’y aller.' });
      if (!t.m && d === 5 && e === 7) dire('45', b - 1, { avant: n, L: [D(6, 'dim7')], dit: 'Basse chromatique entre le 4 et le 5.' });
      if (!t.m && e === 9 && d !== 4 && g(n.q) === 'min') dire('6', b - 1, { avant: n, L: [D(4, '7')], dit: 'Le 3 majeur appelle le 6 mineur.' });
      if (!t.m && d === 7 && e === 0 && z - a >= 8) dire('51', a, { avant: n, L: [D(2, 'm9'), D(7, 'sus4')], dit: 'Partage la mesure du 5 : 2, puis 5 suspendu.' });
      if (!t.m && d === 5 && e === 0 && g(c.q) === 'maj') dire('41', b - 1, { avant: n, L: [D(5, 'm6')], dit: 'Cadence plagale mineure, avant le retour au 1.' });
      if (t.m && d === 0 && e === 5) dire('m14', b - 1, { avant: n, L: [D(0, '7')], dit: 'Le 1 passe en majeur septième pour appeler le 4.' });
    }
    return o.slice(0, 5);
  }

  /* d : accès à l'application. Rend le HTML du niveau demandé. */
  function html(d) {
    const { esc, nmH, song: s, bars, shown, pas, tonA, niveau } = d, E = etats(s, tonA), R = d.runs().filter(([a]) => shown[a]).map(([a, z]) => [a, z, shown[a], pas[a]]), L = bars.filter(b => !b.pick), dt = d.doutes(), mes = k => { const b = bars[d.barAt(k >> 1)]; return b?.n ? 'mesure ' + b.n : 'levée'; };
    const parties = d.pages(), nomme = Object.keys(s.sections).length > 0, T = d.tons();
    const choix = `<div class="ch fn3" role="group" aria-label="Niveau de lecture">${['Essentiel', 'Musicien', 'Direction'].map((n, i) => `<button data-a="fniv" data-v="${i}" aria-pressed="${niveau === i}">${n}</button>`).join('')}</div>`;
    const info = (nom, val, etat, act, v, note = '') => `<div class="fln"><button data-a="${act}"><span>${nom}</span><b>${val}</b>${note ? `<small>${note}</small>` : ''}</button>${marque(etat)}${etat === 'est' && v && !d.lecture ? `<button class="btn" data-a="fvu" data-v="${v}" aria-label="${nom} : ${val}, confirmer">Confirmer</button>` : ''}</div>`;
    const tete = info('Ton', esc(d.tonNom(tonA(0))) + (T.length > 1 ? `, puis ${T.slice(1).map(t => esc(d.tonNom(t))).join(', ')}` : ''), E.ton, 'tons', 'k', niveau ? Math.round(E.tenue * 100) + ' % du temps dans ce ton' : '') + info('Tempo', Math.round(d.bpm() * s.speed) + ' BPM', E.bpm, 'tempo', 'b', niveau && s.tp?.length > 1 && !s.demo ? 'autres lectures : ' + s.tp.slice(1).map(q => q[0]).join(', ') : '') + info('Mesure', esc(d.mesNom()), E.mes, 'tempo', 'm');
    const douteux = dt.length ? `<button class="btn dv" data-a="doubt">${pl(dt.length, 'accord')} à vérifier</button>` : `<p class="note">${s.conf ? 'Aucun accord ne demande de vérification.' : 'Ce titre vient d’une ancienne version : NpBeat ne sait pas quels accords sont fragiles.'}</p>`;
    const boucle = P => `<div class="bo">${P.bars.map(b => { const o = []; for (let k = 2 * b.a; k < 2 * b.z; k++) { const c = shown[k]; if (!c || pas[k]) continue; const h = nmH(c); if (o.at(-1) !== h) o.push(h); } return `<button data-a="va" data-v="${2 * b.a}" aria-label="Aller à la mesure ${b.n}">${o.slice(0, 4).join(' ') || '–'}</button>`; }).join('')}${P.n > 1 ? `<i>× ${P.n}</i>` : ''}</div>`;
    const plan = parties.map(P => `<div class="pa"><h4>${esc(P.name || (nomme ? 'Début' : mes(2 * P.bars[0].a)))}</h4>${boucle(P)}</div>`).join('');
    if (niveau === 0) return choix + `<div class="fi">${tete}</div>${douteux}<h3>Le chant en bref</h3>${plan}${nomme ? '' : '<p class="note">Les parties n’ont pas encore de nom. Touche Corriger, puis une mesure, pour écrire Couplet ou Refrain.</p>'}`;

    if (niveau === 1) {
      const G = new Map(); let tot = 0; for (const [a, z, c, p] of R) { if (p) continue; const h = nmH(c), f = NpHarmonie.fonction(d.up(c), d.upT(a), null, null), x = G.get(h) || G.set(h, { n: 0, f, a, c, est: 0 }).get(h); x.n += z - a; tot += z - a; if (s.conf?.[a] < 70) x.est++; }
      const acc = [...G].sort((a, b) => b[1].n - a[1].n), ligne = ([h, x]) => `<button class="ac" data-a="va" data-v="${x.a}"><b>${h}</b><span>${esc(x.f?.nom || '')}${x.est ? ' <em class="etq est">estimé</em>' : ''}</span><i style="--l:${Math.max(3, Math.round(x.n / tot * 100))}%"></i><small>${Math.round(x.n / tot * 100)} %</small></button>`;
      const P = new Map(); for (const [a, , c, p] of R) if (p) { const h = nmH(c); (P.get(h) || P.set(h, []).get(h)).push(a); } const inv = acc.filter(([, x]) => x.c.b != null), rich = acc.filter(([, x]) => !['', 'm'].includes(x.c.q));
      const res = (t, X) => X.length ? `<p class="rs"><span>${t}</span> ${X.map(([h]) => `<b>${h}</b>`).join(' ')}</p>` : '';
      return choix + `<div class="fi">${tete}</div>${douteux}<h3>Les accords, par temps joué</h3>${acc.slice(0, 8).map(ligne).join('')}${res('Basse sur une autre note', inv)}${res('Accords enrichis', rich)}
        ${P.size ? `<h3>Accords de passage</h3>${[...P].slice(0, 6).map(([h, K]) => `<p class="rs"><b>${h}</b> ${K.slice(0, 5).map(k => `<button data-a="va" data-v="${k}">${mes(k)}</button>`).join(' ')}${K.length > 5 ? ` et ${K.length - 5} autres` : ''}</p>`).join('')}` : ''}
        ${s.acd != null && Math.abs(s.acd) >= 12 ? `<p class="note">L’enregistrement est accordé ${s.acd > 0 ? 'plus haut' : 'plus bas'} que le diapason, d’environ ${Math.abs(s.acd)} centièmes de demi-ton. Accorde-toi dessus pour jouer avec.</p>` : ''}
        <p class="pf">${d.lecture ? '' : '<button class="btn main" data-p="travail">Travailler la basse</button>'}<button class="btn" data-a="chant">Tons et cadences</button></p>`;
    }
    const secs = t => (t / 60 | 0) + ':' + String(Math.round(t % 60)).padStart(2, '0'), ID = idees(R.filter(r => !r[3]), tonA), points = [];
    if (E.bpm === 'est') points.push(['tempo', 'Le tempo : bats la mesure sur le chant']); if (E.ton === 'est') points.push(['tons', 'Le ton : ' + Math.round(E.tenue * 100) + ' % des accords y entrent']); if (E.mes === 'est') points.push(['tempo', 'La mesure et le premier temps']); if (dt.length) points.push(['doubt', pl(dt.length, 'accord') + ' que le moteur n’entend pas nettement']); if (!nomme) points.push(['edit', 'Le nom des parties']);
    let k0 = 0; const rangs = parties.map(P => { const a = P.all[0], z = P.all.at(-1), t = tonA(2 * a.a); return `<button class="pl" data-a="va" data-v="${2 * a.a}"><b>${esc(P.name || (a.n === z.n ? 'Mesure ' + a.n : 'Mesures ' + a.n + ' à ' + z.n))}</b><span>${pl(P.all.length, 'mesure')}, ${secs((s.beats[z.z] ?? s.dur) - s.beats[a.a])}${T.length > 1 ? ', ' + esc(d.tonNom(t)) : ''}</span></button>`; }).join('');
    return choix + `<div class="fi">${tete}</div><h3>À régler avant la répétition</h3>${points.length ? points.map(([a, t]) => `<button class="po" data-a="${a}">${t}</button>`).join('') : '<p class="note">Rien à régler : ton, tempo, mesure et accords sont confirmés.</p>'}
      <h3>Plan du chant</h3>${rangs}
      ${T.length > 1 ? `<h3>Changements de ton</h3>${T.slice(1).map((t, i) => `<p class="rs"><button data-a="va" data-v="${t.k}">${mes(t.k)}</button> ${esc(d.tonNom(t))}, ${esc(NpHarmonie.nomChangement(T[i], t))}</p>`).join('')}` : ''}
      ${ID.length ? `<h3>Idées d’arrangement ${marque('sug')}</h3><p class="note" style="margin-top:0">Rien de cela n’est dans l’enregistrement. Garde ce qui sert le chant.</p>${ID.map(x => `<p class="rs"><button data-a="va" data-v="${Math.max(0, x.k)}">${mes(Math.max(0, x.k))}</button> ${x.L.map(c => `<b>${nmH({ ...c, t: tonA(x.k).r })}</b>`).join(' puis ')} avant <b>${nmH(x.avant)}</b><small>${esc(x.dit)}</small></p>`).join('')}` : ''}
      <p class="pf"><button class="btn" data-a="pitch">Changer le ton du groupe</button><button class="btn" data-a="stage">Ouvrir la scène</button></p>`;
  }
  return { html, etats, idees, tenue };
})();
if (typeof module !== 'undefined') { global.NpHarmonie ??= require('./harmonie.js'); module.exports = NpFiche; }
