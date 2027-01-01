/* NpBeat, métronome. plan() est une fonction pure : elle donne l'heure exacte de chaque battement, sans dérive.
   ecran() dessine la page. Les battements sont confiés d'avance à l'horloge du son : un écran occupé ne les décale pas.
   Tests : node test/metronome.test.js et python3 test/outils.py */
const NpMetronome = (() => {
  const borne = (v, a, z) => Math.max(a, Math.min(z, v)), MESURES = [['2/4', 2], ['3/4', 3], ['4/4', 4], ['5/4', 5], ['6/4', 6], ['7/4', 7], ['6/8', 2, 1], ['9/8', 3, 1], ['12/8', 4, 1]];
  const accents = n => Array.from({ length: n }, (_, i) => i ? 1 : 2), defaut = () => ({ bpm: 80, mesure: '4/4', sub: 1, acc: accents(4), son: 'bois', vibre: 0, monte: 0, vers: 120, pas: 4, chaque: 4, muet: 0, joue: 3, tait: 1 });
  /* Réglages lus d'une sauvegarde : tout ce qui sort des bornes revient à la valeur courante */
  const propre = o => { const d = defaut(), r = { ...d, ...(o && typeof o === 'object' ? o : {}) }, M = MESURES.find(m => m[0] === r.mesure) || MESURES[2], n = (v, a, z, w) => Number.isFinite(+v) ? borne(Math.round(+v), a, z) : w; r.mesure = M[0]; r.bpm = n(r.bpm, 30, 260, d.bpm); r.sub = [1, 2, 3, 4].includes(+r.sub) ? +r.sub : 1; r.acc = Array.isArray(r.acc) && r.acc.length === M[1] && r.acc.every(a => [0, 1, 2].includes(a)) ? r.acc : accents(M[1]); r.son = ['bois', 'clic', 'doux'].includes(r.son) ? r.son : 'bois'; r.vers = n(r.vers, 30, 260, d.vers); r.pas = n(r.pas, 1, 20, d.pas); r.chaque = n(r.chaque, 1, 16, d.chaque); r.joue = n(r.joue, 1, 16, d.joue); r.tait = n(r.tait, 1, 16, d.tait); for (const k of ['vibre', 'monte', 'muet']) r[k] = r[k] ? 1 : 0; return r; };
  const temps = o => (MESURES.find(m => m[0] === o.mesure) || MESURES[2])[1], ternaire = o => !!(MESURES.find(m => m[0] === o.mesure) || [])[2];

  /* Suite des battements. o est relu à chaque battement : un réglage changé en route prend effet au suivant.
     Chaque battement : {t, temps, sous, mesure, force (0 muet, 1 léger, 2 normal, 3 fort), bpm} */
  function plan(o, t0) {
    let ancre = t0, faits = 0, bpm = o.bpm, m = 0, k = 0, s = 0, vuBpm = o.bpm, vuSub = 0;
    const cran = () => { if (o.bpm !== vuBpm) { vuBpm = bpm = o.bpm; return true; } return false; };
    return { get bpm() { return bpm; }, suivant() {
      const sub = ternaire(o) ? 3 : o.sub, n = temps(o); if (k >= n) { k = 0; m++; } if (s >= sub) s = 0;
      if (cran() || sub !== vuSub) { ancre += vuSub ? faits * this.d : 0; faits = 0; vuSub = sub; this.d = 60 / bpm / sub; }
      const tu = o.muet && m % (o.joue + o.tait) >= o.joue, a = o.acc[k] ?? 1, r = { t: ancre + faits * this.d, temps: k, sous: s, mesure: m, force: tu ? 0 : s ? (a || ternaire(o) ? (ternaire(o) && o.sub === 1 ? 0 : 1) : 1) : a ? a + 1 : 0, tu: !!tu, bpm };
      faits++; if (++s >= sub) { s = 0; if (++k >= n) { k = 0; m++; if (o.monte && m % o.chaque === 0 && bpm !== o.vers) { const sens = o.vers > bpm ? 1 : -1; bpm = sens > 0 ? Math.min(o.vers, bpm + o.pas) : Math.max(o.vers, bpm - o.pas); ancre += faits * this.d; faits = 0; this.d = 60 / bpm / sub; } } }
      return r; }, d: 0 };
  }

  /* Tempo tapé : médiane des écarts, les frappes oubliées ou doublées ne comptent pas */
  function taper() { let L = []; return t => { if (L.length && t - L.at(-1) > 2.4) L = []; L.push(t); if (L.length > 9) L.shift(); if (L.length < 3) return null; const d = L.slice(1).map((v, i) => v - L[i]).sort((a, b) => a - b), m = d[d.length >> 1], g = d.filter(v => Math.abs(v / m - 1) < .25); return borne(Math.round(60 * g.length / g.reduce((a, b) => a + b, 0)), 30, 260); }; }

  /* Un battement joué par l'horloge du son */
  const SONS = { bois: [[2100, .9, 'triangle', .035], [1450, .55, 'triangle', .03], [1050, .28, 'triangle', .022]], clic: [[1600, .5, 'square', .02], [1000, .3, 'square', .018], [800, .14, 'square', .014]], doux: [[1320, .8, 'sine', .09], [880, .55, 'sine', .08], [660, .28, 'sine', .06]] };
  function sonner(c, sortie, son, force, t) { if (!force) return; const [f, g, type, d] = SONS[son][3 - force], o = c.createOscillator(), v = c.createGain(); o.type = type; o.frequency.setValueAtTime(f * (son === 'bois' ? 1.5 : 1), t); o.frequency.exponentialRampToValueAtTime(f, t + .008); v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(g, t + .0015); v.gain.exponentialRampToValueAtTime(.0001, t + d + .02); o.connect(v).connect(sortie); o.start(t); o.stop(t + d + .03); }

  /* Page. d : {son: () => AudioContext, lire, ecrire, avant (coupe le chant), actif(bool), chant: () => {bpm, mesure} ou null, toast} */
  function ecran(R, d) {
    let o = propre(d.lire()), P = null, file = [], minuteur = 0, image = 0, attente = 0; const T = taper(), $ = s => R.querySelector(s), garder = () => d.ecrire(o), marche = () => !!P;
    const MOT = ['muet', 'normal', 'fort'], ACC = o => o.acc.map((a, i) => `<button data-me="acc" data-v="${i}" class="f${a}" aria-label="Temps ${i + 1}, ${MOT[a]}"><i></i>${i + 1}</button>`).join('');
    function dessine() {
      const tern = ternaire(o), ch = d.chant();
      R.innerHTML = `<div class="oa"><div class="me-t"><button data-me="moins" aria-label="Un de moins"><svg class="i"><path d="M5 12h14"/></svg></button><p><output id="me-b">${o.bpm}</output><span>${tern ? 'noires pointées' : 'noires'} par minute</span></p><button data-me="plus" aria-label="Un de plus"><svg class="i"><path d="M12 5v14M5 12h14"/></svg></button></div>
      <input id="me-r" type="range" min="30" max="260" value="${o.bpm}" aria-label="Tempo">
      <div class="me-a" role="group" aria-label="Accents : touche un temps pour le rendre fort, normal ou muet">${ACC(o)}</div>
      <p class="note me-c">Touche un temps pour le rendre fort, normal ou muet.</p>
      <div class="me-d"><button class="btn" data-me="tap">Taper le tempo</button><button class="btn main" data-me="go" aria-pressed="${marche()}">${marche() ? 'Arrêter' : 'Démarrer'}</button></div>
      </div><div class="ob"><div class="me-g"><label>Mesure<select id="me-m">${MESURES.map(m => `<option${m[0] === o.mesure ? ' selected' : ''}>${m[0]}</option>`).join('')}</select></label><label>Entre les temps<select id="me-s">${(tern ? [[1, 'Rien'], [3, 'Les trois croches']] : [[1, 'Rien'], [2, 'Croches'], [3, 'Triolets'], [4, 'Doubles croches']]).map(([v, l]) => `<option value="${v}"${(tern ? (o.sub === 1 ? 1 : 3) : o.sub) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
      ${ch ? `<p class="pf"><button class="btn" data-me="chant">Prendre le tempo du chant, ${ch.bpm}</button></p>` : ''}
      <h3>Travailler le tempo</h3>
      <div class="me-e"><button data-me="monte" aria-pressed="${!!o.monte}">Accélérer peu à peu</button>${o.monte ? `<p><label>jusqu’à<input id="me-vers" type="number" inputmode="numeric" min="30" max="260" value="${o.vers}"></label><label>de<input id="me-pas" type="number" inputmode="numeric" min="1" max="20" value="${o.pas}"></label><label>toutes les<input id="me-chaque" type="number" inputmode="numeric" min="1" max="16" value="${o.chaque}"></label><span>mesures</span></p>` : '<small>Le tempo monte tout seul jusqu’à ton objectif.</small>'}</div>
      <div class="me-e"><button data-me="muet" aria-pressed="${!!o.muet}">Mesures muettes</button>${o.muet ? `<p><label>jouer<input id="me-joue" type="number" inputmode="numeric" min="1" max="16" value="${o.joue}"></label><label>taire<input id="me-tait" type="number" inputmode="numeric" min="1" max="16" value="${o.tait}"></label><span>mesures</span></p>` : '<small>Le clic se tait par moments : tu tiens le tempo seul, puis tu vérifies.</small>'}</div>
      <div class="me-g"><label>Son<select id="me-son">${[['bois', 'Bois'], ['clic', 'Clic sec'], ['doux', 'Doux']].map(([v, l]) => `<option value="${v}"${o.son === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>${'vibrate' in navigator ? `<label>Vibration<select id="me-vib"><option value="0">Non</option><option value="1"${o.vibre ? ' selected' : ''}>Sur chaque temps</option></select></label>` : ''}</div></div>`;
    }
    function regler(k, v) { o = propre({ ...o, [k]: v }); garder(); }
    function tempo(v) { regler('bpm', v); const b = $('#me-b'); if (b) b.textContent = o.bpm; const r = $('#me-r'); if (r) r.value = o.bpm; if (P) P.o.bpm = o.bpm; }
    function boucle() { if (!P) return; const c = P.c, loin = c.currentTime + (document.hidden ? 1.6 : .25); while (P.q.t < loin) { const q = P.q; sonner(c, P.g, o.son, q.force, Math.max(q.t, c.currentTime)); if (q.t < c.currentTime) P.retard++; if (!q.sous) file.push(q); P.q = P.p.suivant(); } }
    function voir() { if (!P) return; const t = P.c.currentTime - (P.c.outputLatency || 0); let q = null; while (file.length && file[0].t <= t) q = file.shift(); if (q) { [...R.querySelectorAll('.me-a button')].forEach((b, i) => b.classList.toggle('on', i === q.temps)); $('.me-a')?.classList.toggle('tu', q.tu); if (o.monte) { const b = $('#me-b'); if (b && +b.textContent !== q.bpm) b.textContent = q.bpm; } if (o.vibre && q.force) navigator.vibrate?.(q.force > 2 ? 40 : 18); } image = requestAnimationFrame(voir); }
    function demarrer() { if (P) return; d.avant(); const c = d.son(); c.resume?.(); const g = c.createGain(); g.gain.value = 1; g.connect(c.destination); const vue = new Proxy({}, { get: (_, k) => k === 'bpm' ? P?.o.bpm ?? o.bpm : o[k] }); P = { c, g, o: { bpm: o.bpm }, retard: 0 }; P.p = plan(vue, c.currentTime + .12); P.q = P.p.suivant(); file = []; minuteur = setInterval(boucle, 25); boucle(); voir(); d.actif(true); bouton(); }
    function arreter() { if (!P) return; clearInterval(minuteur); cancelAnimationFrame(image); const { g, c } = P; g.gain.setTargetAtTime(0, c.currentTime, .005); setTimeout(() => g.disconnect(), 100); P = null; file = []; R.querySelectorAll('.me-a .on').forEach(b => b.classList.remove('on')); const b = $('#me-b'); if (b) b.textContent = o.bpm; d.actif(false); bouton(); }
    const bouton = () => { const b = $('[data-me=go]'); if (b) { b.textContent = marche() ? 'Arrêter' : 'Démarrer'; b.ariaPressed = marche(); } };
    const pas = { moins: -1, plus: 1 }; let rep = 0;
    const lache = () => { clearTimeout(rep); rep = 0; };
    R.addEventListener('pointerdown', e => { const b = e.target.closest('[data-me]'), v = b && pas[b.dataset.me]; if (v) { let n = 0; const f = () => { n++; tempo(o.bpm + v * (n > 14 ? 5 : 1)); rep = setTimeout(f, n < 2 ? 420 : 90); }; f(); } if (b?.dataset.me === 'tap') { e.preventDefault(); const v2 = T(e.timeStamp / 1000); b.textContent = v2 ? 'Continue, ' + v2 : 'Encore'; clearTimeout(attente); attente = setTimeout(() => { b.textContent = 'Taper le tempo'; }, 2400); if (v2) tempo(v2); } });
    for (const x of ['pointerup', 'pointercancel', 'pointerleave']) R.addEventListener(x, lache);
    R.addEventListener('click', e => { const b = e.target.closest('[data-me]'); if (!b) return; const k = b.dataset.me; if (e.detail === 0 && pas[k]) tempo(o.bpm + pas[k]); if (e.detail === 0 && k === 'tap') { const v = T(performance.now() / 1000); if (v) tempo(v); } if (k === 'go') marche() ? arreter() : demarrer(); if (k === 'acc') { const a = [...o.acc], i = +b.dataset.v; a[i] = [2, 0, 1][a[i]]; regler('acc', a); b.className = 'f' + a[i] + (b.classList.contains('on') ? ' on' : ''); b.ariaLabel = `Temps ${i + 1}, ${MOT[a[i]]}`; } if (k === 'monte' || k === 'muet') { regler(k, !o[k]); dessine(); } if (k === 'chant') { const c = d.chant(); if (c) { o = propre({ ...o, bpm: c.bpm, mesure: c.mesure, acc: null }); garder(); if (P) P.o.bpm = o.bpm; dessine(); } } });
    R.addEventListener('input', e => { if (e.target.id === 'me-r') tempo(+e.target.value); });
    R.addEventListener('change', e => { const i = e.target.id, v = e.target.value; if (i === 'me-m') { o = propre({ ...o, mesure: v, acc: null, sub: 1 }); garder(); dessine(); } else if (i === 'me-s') regler('sub', +v); else if (i === 'me-son') regler('son', v); else if (i === 'me-vib') regler('vibre', +v); else if (/^me-(vers|pas|chaque|joue|tait)$/.test(i)) { regler(i.slice(3), v); e.target.value = o[i.slice(3)]; } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) boucle(); });
    return { dessine, demarrer, arreter, marche, get etat() { return P; } };
  }
  return { plan, taper, propre, defaut, temps, ternaire, MESURES, sonner, ecran };
})();
if (typeof module !== 'undefined') module.exports = NpMetronome;
