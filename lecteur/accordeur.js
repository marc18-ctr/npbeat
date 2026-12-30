/* NpBeat, accordeur. hauteur() est une fonction pure ; ecran() dessine la page et écoute le micro.
   Un micro de téléphone entend mal sous 150 Hz : le Si grave (31 Hz) lui parvient surtout par ses harmoniques.
   Trois étapes : la durée au bout de laquelle le son entier se répète (méthode de McLeod et Wyvill, 2005), l'octave, puis chaque harmonique relue pour corriger la raideur de la corde.
   Une corde grave est raide : ses harmoniques sont un peu trop hautes. Sans correction, un micro qui n'entend qu'elles donne 5 cents de trop, parfois 12.
   Tests : node test/accordeur.test.js. Mesures sur de vraies basses : node eval/basse/mesurer.js */
const NpAccordeur = (() => {
  const A = 69, midiHz = (m, la = 440) => la * Math.pow(2, (m - A) / 12), hzMidi = (f, la = 440) => A + 12 * Math.log2(f / la);
  /* Accordages, de la corde la plus grave à la plus aiguë, en numéros MIDI */
  const ACCORDAGES = {
    5: [['Standard', [23, 28, 33, 38, 43]], ['Un demi-ton plus bas', [22, 27, 32, 37, 42]], ['Corde aiguë en Do', [28, 33, 38, 43, 48]]],
    4: [['Standard', [28, 33, 38, 43]], ['Un demi-ton plus bas', [27, 32, 37, 42]], ['Un ton plus bas', [26, 31, 36, 41]], ['Mi descendu en Ré', [26, 33, 38, 43]], ['Si, Mi, La, Ré', [23, 28, 33, 38]]]
  };

  /* Passe-bas puis réduction : vers 11 kHz, largement assez pour une basse et ses harmoniques utiles */
  function reduire(x, sr) {
    const q = Math.max(1, Math.round(sr / 11025)), n = Math.floor(x.length / q), y = new Float32Array(n), s = sr / q; if (q === 1) return { y: Float32Array.from(x), s };
    const L = 4 * q + 1, h = new Float32Array(L); let g = 0; for (let i = 0; i < L; i++) { const t = i - (L - 1) / 2, c = t ? Math.sin(Math.PI * t / q * .9) / (Math.PI * t) : .9 / q; h[i] = c * (.5 - .5 * Math.cos(2 * Math.PI * (i + .5) / L)); g += h[i]; }
    for (let k = 0; k < n; k++) { const c = k * q; let v = 0; for (let i = 0; i < L; i++) v += h[i] * (x[c + i - (L >> 1)] || 0); y[k] = v / g; } return { y, s };
  }

  function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } } for (let l = 2; l <= n; l <<= 1) { const w = -2 * Math.PI / l, h = l >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(w * k), d = Math.sin(w * k); for (let i = k; i < n; i += l) { const j = i + h, x = re[j] * c - im[j] * d, y = re[j] * d + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } } } }
  /* Fréquence de la première harmonique, d'après toutes celles qu'on entend : (f_n / n)² = f0² (1 + B n²), B étant la raideur de la corde */
  function affiner(y, s, f) {
    const N = y.length; let M = 8192; while (M < 2 * N) M <<= 1; const re = new Float64Array(M), im = new Float64Array(M); for (let i = 0; i < N; i++) re[i] = y[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); fft(re, im);
    const mag = k => Math.hypot(re[k], im[k]), H = s / M, L = []; let best = f, B = 0;
    for (let tour = 0; tour < 3; tour++) {
      L.length = 0; let top = 0; for (let n = 1; n <= 24; n++) { const c = n * best * Math.sqrt(1 + B * n * n); if (c > .42 * s) break; const w = Math.max(2, Math.min(.35 * f, c * .012 + 1.5) / H), a = Math.max(2, Math.floor(c / H - w)), z = Math.ceil(c / H + w); let j = a; for (let k = a; k <= z; k++) if (mag(k) > mag(j)) j = k; if (j === a || j === z) continue; const p = Math.log(mag(j - 1) + 1e-12), q = Math.log(mag(j) + 1e-12), r = Math.log(mag(j + 1) + 1e-12), o = .5 * (p - r) / (p - 2 * q + r || 1); L.push([n, (j + o) * H, mag(j)]); top = Math.max(top, mag(j)); }
      const P = L.filter(l => l[2] > .04 * top); if (!P.length) return { f, B: 0, n: 0 };
      // moindres carrés pondérés ; avec peu d'harmoniques, la raideur est tirée vers une valeur courante pour une basse
      let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0; for (const [n, h, m] of P) { const w = Math.pow(m / top, .6) * n * n, v = (h / n) * (h / n); a11 += w; a12 += w * n * n; a22 += w * Math.pow(n, 4); b1 += w * v; b2 += w * n * n * v; }
      const F = best * best, lam = 6e3; a22 += lam; b2 += lam * F * 6e-5; const D = a11 * a22 - a12 * a12; if (!(Math.abs(D) > 1e-9)) return { f, B: 0, n: P.length };
      const A0 = (b1 * a22 - b2 * a12) / D, B0 = (a11 * b2 - a12 * b1) / D; if (!(A0 > 0)) return { f, B: 0, n: P.length }; B = Math.max(0, Math.min(8e-4, B0 / A0)); best = Math.sqrt(B === B0 / A0 ? A0 : (b1 - 0) / (a11 + B * a12)); if (Math.abs(best / f - 1) > .03) return { f, B: 0, n: 0 }; L.ok = P.length;
    }
    return { f: best * Math.sqrt(1 + B), B, n: L.ok };
  }

  /* Rend {f, clair, fort} ou null. clair : ressemblance du son avec lui-même une période plus tard (1 = parfaite). fort : niveau efficace. */
  function hauteur(x, sr, { min = 26, max = 420 } = {}) {
    const { y, s } = reduire(x, sr), N = y.length; let m = 0; for (const v of y) m += v / N; let e = 0; for (let i = 0; i < N; i++) { y[i] -= m; e += y[i] * y[i]; } const fort = Math.sqrt(e / N); if (fort < 2e-4) return null;
    const T0 = Math.max(2, Math.floor(s / max)), T1 = Math.min(Math.floor(N / 2) - 1, Math.ceil(s / min)), W = N - T1 - 1; if (T1 <= T0 + 2) return null;
    // ressemblance normalisée, sur une fenêtre de même longueur pour tous les décalages
    const d = new Float32Array(T1 + 2); let a = 0; for (let i = 0; i < W; i++) a += y[i] * y[i]; let b = a;
    for (let t = 0; t <= T1 + 1; t++) { let r = 0; for (let i = 0; i < W; i++) r += y[i] * y[i + t]; d[t] = a + b > 0 ? 2 * r / (a + b) : 0; b += y[W + t] * y[W + t] - y[t] * y[t]; }
    const S = []; let t = 1; while (t < T1 && d[t] > 0) t++; for (t = Math.max(t, T0); t <= T1; t++) if (d[t] > 0 && d[t] >= d[t - 1] && d[t] > d[t + 1]) S.push(t); if (!S.length) return null;
    const pic = t => { const p = d[t - 1], q = d[t], r = d[t + 1], k = p - 2 * q + r, o = k ? .5 * (p - r) / k : 0; return [t + o, q - .25 * (p - r) * o]; }, P = S.map(pic), top = Math.max(...P.map(p => p[1])); if (top < .5) return null;
    let [T, clair] = P.find(p => p[1] > .9 * top);
    // Octave et douzième : si les harmoniques propres à une note deux ou trois fois plus grave portent de l'énergie, la période trouvée n'est qu'une fraction
    const amp = f => { const w = 2 * Math.PI * f / s; let c = 0, q = 0; for (let i = 0; i < N; i++) { const h = y[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); c += h * Math.cos(w * i); q += h * Math.sin(w * i); } return Math.hypot(c, q); };
    for (let tour = 0; tour < 3; tour++) { const f = s / T; let mieux = null; for (const k of [2, 3]) { if (f / k < min) continue; const p2 = P.find(p => Math.abs(p[0] / T - k) < .02 * k); if (!p2 || p2[1] < clair - .02) continue; let seul = 0, commun = 0; for (let h = 1; h <= 4 * k; h++) h % k ? seul += amp(h * f / k) : commun += amp(h * f / k); if (seul > .12 * (k - 1) * commun) { mieux = p2; break; } } if (!mieux) break; [T, clair] = mieux; }
    const g = affiner(y, s, s / T); return { f: g.f, clair, fort, raideur: g.B, lus: g.n };
  }

  /* Corde visée : la plus proche, à moins de 3 demi-tons et demi. Si l'une est choisie à la main, une lecture à l'octave est ramenée, à moins d'un demi-ton près ;
     sinon la note est dite « loin », car conseiller de tendre une corde qu'on a confondue avec une autre pourrait la casser. */
  function viser(f, cordes, la = 440, choix = null) {
    const m = hzMidi(f, la); if (choix != null) { const c = cordes[choix], o = Math.round((m - c) / 12), v = Math.abs(m - 12 * o - c) < 1 ? m - 12 * o - c : m - c; return { i: choix, cents: 100 * v, loin: Math.abs(v) > 5 }; }
    let i = 0; cordes.forEach((c, k) => { if (Math.abs(m - c) < Math.abs(m - cordes[i])) i = k; }); const d = m - cordes[i]; return Math.abs(d) > 3.5 ? null : { i, cents: 100 * d, loin: false };
  }
  /* Suivi : décide ce que l'écran peut affirmer. Un ronflement secteur (50 ou 60 Hz) est stable et colle au plancher de bruit ; une corde pincée dépasse ce plancher, puis son niveau tombe (sauf si une autre note vient de s'éteindre : c'est alors le ronflement qu'on retrouve).
     pousser(x, sr, t) rend {f, m, tenu} : f la médiane des dernières lectures cohérentes, tenu vrai si la note n'est plus entendue mais reste affichée. */
  function suivi() {
    let plancher = null, L = [], vu = null, F = []; return { pousser(x, sr, t) {
      const r = hauteur(x, sr), fort = r ? r.fort : Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length); plancher = plancher == null ? fort : Math.min(fort, plancher * 1.004);
      F = F.filter(q => t - q.t < .8); F.push({ t, fort }); const secteur = r && [50, 60, 100, 120, 150].some(h => Math.abs(r.f - h) < .012 * h), tombe = r && r.clair > .95 && t - F[0].t > .4 && fort < .88 * F[0].fort && (!vu || Math.abs(1200 * Math.log2(r.f / vu.f)) < 60), monte = fort > 2 * plancher || tombe; let ok = r && r.clair > .8 && (monte || !secteur && r.clair > .9);
      if (ok) { L = L.filter(q => t - q.t < .7); if (L.length && Math.abs(1200 * Math.log2(r.f / mediane(L.map(q => q.f)))) > 60) L = L.length > 2 ? L.slice(-1) : []; L.push({ t, f: r.f }); if (L.length >= 3) vu = { t, f: mediane(L.slice(-5).map(q => q.f)), clair: r.clair }; }
      if (!vu || t - vu.t > 2.5) return null; return { f: vu.f, tenu: t - vu.t > .25, clair: vu.clair }; }, vider() { L = []; F = []; vu = null; }, get plancher() { return plancher; } };
  }
  const mediane = a => { const b = [...a].sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };

  /* Note de référence à écouter : des harmoniques jusqu'à 1 kHz, sinon un haut-parleur de téléphone reste muet sur un Si grave */
  function diapason(c, f) { const n = Math.max(6, Math.min(32, Math.ceil(1000 / f))), re = new Float32Array(n + 1), im = new Float32Array(n + 1); for (let k = 1; k <= n; k++) im[k] = Math.pow(k, -.55); const o = c.createOscillator(), g = c.createGain(); o.setPeriodicWave(c.createPeriodicWave(re, im)); o.frequency.value = f; g.gain.setValueAtTime(.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(.32, c.currentTime + .03); o.connect(g).connect(c.destination); o.start(); return () => { g.gain.cancelScheduledValues(c.currentTime); g.gain.setTargetAtTime(.0001, c.currentTime, .05); o.stop(c.currentTime + .4); }; }

  /* Page. d : {son, lire, ecrire, cordes: () => 4 ou 5, nom: midi => 'Mi', avant, actif, chant: () => {titre, cents} ou null, toast} */
  const JUSTE = 5, borne = (v, a, z) => Math.max(a, Math.min(z, v));
  function ecran(R, d) {
    let e = { la: 440, acc: 0, chant: 0, ...d.lire() }, choix = null, flux = null, src = null, ana = null, image = 0, dernier = 0, S = suivi(), ton = null, faites = new Set(), tient = 0, dit = '', buf = null; const $ = s => R.querySelector(s), nc = () => d.cordes();
    const listes = () => [...ACCORDAGES[nc()], ['Toutes les notes', null]], cordes = () => (listes()[e.acc] || listes()[0])[1], la = () => { const c = e.chant && d.chant(); return e.la * (c ? Math.pow(2, c.cents / 1200) : 1); }, garder = () => d.ecrire(e);
    const PH = { rien: 'Joue une corde à vide', bas: 'Trop bas, tends la corde', haut: 'Trop haut, détends la corde', juste: 'Juste', loin: 'Loin de la note, vérifie la corde' };
    function dessine() {
      if (!listes()[e.acc]) e.acc = 0; const C = cordes(), ch = d.chant(); if (choix != null && (!C || choix >= C.length)) choix = null; faites = new Set([...faites].filter(i => C && i < C.length));
      R.innerHTML = `<div class="oa"><div class="ac-n"><b id="ac-note">${flux ? '–' : 'Prêt'}</b><span id="ac-corde">${flux ? '' : C ? C.length + ' cordes, ' + listes()[e.acc][0].toLowerCase() : 'toutes les notes'}</span></div>
      <div class="ac-j" aria-hidden="true"><i class="z"></i>${[-50, -25, 25, 50].map(v => `<s style="left:${50 + v}%"></s>`).join('')}<i id="ac-a" hidden></i></div>
      <p class="ac-l" aria-hidden="true"><span>trop bas</span><span id="ac-c"></span><span>trop haut</span></p>
      <p id="ac-d" role="status">${flux ? PH.rien : 'Pose le téléphone près de l’ampli, ou contre le corps de la basse.'}</p>
      </div><div class="ob">${C ? `<div class="ac-s" role="group" aria-label="Cordes, de la plus grave à la plus aiguë" style="grid-template-columns:repeat(${C.length},minmax(0,1fr))">${C.map((m, i) => `<button data-ac="corde" data-v="${i}" aria-pressed="${choix === i}" class="${faites.has(i) ? 'ok' : ''}"><b>${d.nom(m)}</b><small>${faites.has(i) ? 'juste' : 'corde ' + (C.length - i)}</small></button>`).join('')}</div>` : ''}
      <div class="me-d"><button class="btn" data-ac="ref" aria-pressed="${!!ton}">${ton ? 'Couper la note' : 'Entendre la note'}</button><button class="btn main" data-ac="go" aria-pressed="${!!flux}">${flux ? 'Arrêter' : 'Accorder'}</button></div>
      <div class="me-g"><label>Accordage<select id="ac-acc">${listes().map((l, i) => `<option value="${i}"${i === +e.acc ? ' selected' : ''}>${l[0]}</option>`).join('')}</select></label><label>Basse<select id="ac-nb"><option value="4"${nc() === 4 ? ' selected' : ''}>4 cordes</option><option value="5"${nc() === 5 ? ' selected' : ''}>5 cordes</option></select></label></div>
      <div class="me-e"><p class="ac-la"><button data-ac="lam" aria-label="La plus bas"><svg class="i"><path d="M5 12h14"/></svg></button><span>La à ${e.la} Hz</span><button data-ac="lap" aria-label="La plus haut"><svg class="i"><path d="M12 5v14M5 12h14"/></svg></button></p>
      ${ch && Math.abs(ch.cents) >= 4 ? `<button data-ac="chant" aria-pressed="${!!e.chant}">S’accorder sur le chant</button><small>« ${ch.titre} » sonne ${Math.abs(ch.cents)} cents plus ${ch.cents > 0 ? 'haut' : 'bas'} que le La 440. Active ce réglage pour jouer avec l’enregistrement.</small>` : ''}</div>
      <p class="note">Touche une corde pour ne viser qu’elle. Le son reste sur ton appareil, il n’est pas enregistré.</p></div>`; dit = '';
    }
    function montre(v) {
      const n = $('#ac-note'); if (!n) return; const a = $('#ac-a'), C = cordes(); let r = null, nom = '', bas = '';
      if (v) { if (C) { const x = viser(v.f, C, la(), choix); if (x) { r = x; nom = d.nom(C[x.i]); bas = 'corde ' + (C.length - x.i); } } else { const m = hzMidi(v.f, la()), k = Math.round(m); r = { i: null, cents: 100 * (m - k) }; nom = d.nom(k); bas = 'octave ' + (Math.floor(k / 12) - 1); } }
      const etat = !r ? 'rien' : r.loin ? 'loin' : Math.abs(r.cents) <= JUSTE ? 'juste' : r.cents < 0 ? 'bas' : 'haut'; R.dataset.etat = etat; R.classList.toggle('tenu', !!v?.tenu);
      if (r) { n.textContent = nom; $('#ac-corde').textContent = bas; const c = Math.round(r.cents); $('#ac-c').textContent = (c > 0 ? '+' : c < 0 ? '−' : '') + Math.abs(c) + ' cents'; a.hidden = false; a.style.left = 50 + borne(r.cents, -50, 50) + '%'; } else { a.hidden = true; $('#ac-c').textContent = ''; if (!v) { n.textContent = '–'; $('#ac-corde').textContent = ''; } }
      if (etat !== dit) { dit = etat; $('#ac-d').textContent = PH[etat]; }
      const t = performance.now(); if (etat !== 'juste' || v.tenu) tient = 0; else { tient ||= t; if (t - tient > 500 && r.i != null && !faites.has(r.i)) { faites.add(r.i); navigator.vibrate?.(35); const b = R.querySelector(`[data-ac=corde][data-v="${r.i}"]`); if (b) { b.classList.add('ok'); b.querySelector('small').textContent = 'juste'; } } }
    }
    function lire() { if (!ana) return; const t = performance.now(); if (t - dernier > 55 && !ton) { dernier = t; ana.getFloatTimeDomainData(buf); montre(S.pousser(buf, ana.context.sampleRate, t / 1000)); } image = requestAnimationFrame(lire); }
    let demande = 0;
    async function demarrer() {
      if (flux) return; d.avant(); taire(); const moi = ++demande; let f; const c = d.son(); c.resume?.();
      try { f = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch (x) { d.toast(x?.name === 'NotFoundError' ? 'Aucun micro trouvé.' : 'Micro indisponible ici. Ouvre NpBeat dans Chrome plutôt que dans l’application Claude, puis autorise le micro. « Entendre la note » marche sans micro.'); return; }
      if (moi !== demande) { f.getTracks().forEach(t => t.stop()); return; } flux = f; src = c.createMediaStreamSource(f); ana = c.createAnalyser(); ana.fftSize = 16384; ana.smoothingTimeConstant = 0; buf = new Float32Array(16384); src.connect(ana); S = suivi(); f.getAudioTracks()[0].onended = arreter; d.actif(true); dessine(); lire();
    }
    function arreter() { demande++; taire(); if (!flux) return; cancelAnimationFrame(image); flux.getTracks().forEach(t => { t.onended = null; t.stop(); }); try { src.disconnect(); } catch {} flux = src = ana = null; delete R.dataset.etat; d.actif(false); dessine(); }
    function taire() { if (!ton) return; ton(); ton = null; const b = $('[data-ac=ref]'); if (b) { b.textContent = 'Entendre la note'; b.ariaPressed = false; } S.vider(); }
    function sonner() { const C = cordes(), i = choix ?? 0, m = C ? C[i] : 45; if (ton) ton(); d.avant(); const c = d.son(); c.resume?.(); ton = diapason(c, midiHz(m, la())); const b = $('[data-ac=ref]'); b.textContent = 'Couper la note'; b.ariaPressed = true; $('#ac-note').textContent = d.nom(m); $('#ac-corde').textContent = C ? 'corde ' + (C.length - i) : ''; $('#ac-d').textContent = 'Accorde-toi sur cette note'; dit = 'ref'; }
    R.addEventListener('click', x => { const b = x.target.closest('[data-ac]'); if (!b) return; const k = b.dataset.ac;
      if (k === 'go') flux ? arreter() : demarrer(); if (k === 'ref') ton ? taire() : sonner(); if (k === 'corde') { const i = +b.dataset.v; choix = choix === i ? null : i; S.vider(); R.querySelectorAll('[data-ac=corde]').forEach((q, j) => q.ariaPressed = choix === j); if (ton) sonner(); } if (k === 'lam' || k === 'lap') { e.la = borne(e.la + (k === 'lap' ? 1 : -1), 415, 466); garder(); $('.ac-la span').textContent = 'La à ' + e.la + ' Hz'; faites.clear(); if (ton) sonner(); } if (k === 'chant') { e.chant = e.chant ? 0 : 1; garder(); faites.clear(); dessine(); } });
    R.addEventListener('change', x => { if (x.target.id === 'ac-acc') { e.acc = +x.target.value; choix = null; faites.clear(); taire(); garder(); dessine(); } if (x.target.id === 'ac-nb') { choix = null; e.acc = 0; faites.clear(); taire(); garder(); d.cordes(+x.target.value); dessine(); } });
    return { dessine, demarrer, arreter, marche: () => !!flux || !!ton, montre };
  }

  return { hauteur, suivi, diapason, ecran, viser, reduire, midiHz, hzMidi, mediane, ACCORDAGES };
})();
if (typeof module !== 'undefined') module.exports = NpAccordeur;
