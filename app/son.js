/* NpBeat, sortie du son. Une seule porte pour l'horloge audio, le micro et la lecture, la même sur tous les navigateurs.
   - iPhone et iPad : la page se déclare « lecteur de musique » (audioSession « playback »), donc le bouton silencieux ne la coupe pas.
     Le micro refuse ce réglage : il faut passer en « play-and-record » AVANT de le demander, puis revenir. C'est fait ici et nulle part ailleurs.
   - Le son se débloque au premier toucher. Un appel ou l'écran éteint le remet en pause : le toucher suivant le relance.
   - Un son bloqué est dit en clair, avec quoi faire. Un volume à zéro ne se voit pas depuis une page web : l'aide le rappelle.
   Essai : node test/nav/son.js (faux iPhone). Aucun essai automatique ne remplace un vrai iPhone en mode silencieux. */
const NpAppareil = (() => {
  if (typeof navigator === 'undefined') return {};
  const u = navigator.userAgent, doigts = navigator.maxTouchPoints > 1, IOS = /iPhone|iPad|iPod/.test(u) || /Macintosh/.test(u) && doigts, ANDROID = /Android/i.test(u) || /X11; Linux/.test(u) && doigts;
  const nom = /SamsungBrowser/.test(u) ? 'samsung' : /Firefox|FxiOS/.test(u) ? 'firefox' : /Edg/.test(u) ? 'edge' : /Chrome|CriOS/.test(u) ? 'chrome' : 'safari';
  return { IOS, ANDROID, MOBILE: IOS || ANDROID || /Mobile/i.test(u), IPAD: IOS && !/iPhone|iPod/.test(u), nom, version: IOS ? +(u.match(/(?:Version|OS)[ /](\d+)/)?.[1] || 0) : 0, get INSTALLEE() { return !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches); } };
})();

/* d : {cadre (panneau dans une autre page : rien ne change pour elle), sheet, coupe (arrête accordeur et métronome), occupe () => un son est en cours} */
const NpSon = d => {
  const A = NpAppareil; let ctx = null, utile = false, perime = false, prises = 0, relire = true, essai = 0, verif = 0, muet = null;
  const session = t => { if (d.cadre || !navigator.audioSession) return; try { if (navigator.audioSession.type !== t) navigator.audioSession.type = t; } catch {} };
  const lecteur = () => session(prises ? 'play-and-record' : 'playback'); lecteur();

  /* Un court son fabriqué : silence pour les vieux iPhone, note pour l'essai */
  const petit = (f, s) => { const n = Math.round(22050 * s), b = new DataView(new ArrayBuffer(44 + 2 * n)), m = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); m(0, 'RIFF'); b.setUint32(4, 36 + 2 * n, true); m(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 22050, true); b.setUint32(28, 44100, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); m(36, 'data'); b.setUint32(40, 2 * n, true); if (f) for (let i = 0; i < n; i++) b.setInt16(44 + 2 * i, 14000 * Math.sin(2 * Math.PI * f * i / 22050) * Math.min(1, i / 300, (n - i) / 4000), true); return new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }))); };
  /* Avant iOS 17, « lecteur de musique » n'est pas sûr : un silence joué en boucle pendant les clics donne le même droit */
  const ancien = A.IOS && !d.cadre && (!navigator.audioSession || A.version < 17);
  function couvrir() { if (!ancien || prises) return; if (!muet) { muet = petit(0, 1); muet.loop = true; setInterval(() => { if (!muet.paused && (document.hidden || !d.occupe())) muet.pause(); }, 4000); } if (muet.paused) muet.play().catch(() => {}); }

  const creer = () => { ctx = new (window.AudioContext || window.webkitAudioContext)(); utile = false; return ctx; };
  const relancer = c => { if (c.state !== 'running' && c.state !== 'closed') c.resume().catch(() => {}); };
  /* L'horloge du son, prête à servir. Refaite si l'appareil l'a perdue ou si le micro a changé sa cadence. */
  function ac() {
    if (ctx && (perime || ctx.state === 'closed')) { const v = ctx; ctx = null; if (v.state !== 'closed') v.close().catch(() => {}); } perime = false;
    const c = ctx || creer(); utile = true; relancer(c); if (!d.cadre) { couvrir(); surveiller(c); } return c;
  }
  /* Certains iPhone disent « ça joue » alors que l'horloge est arrêtée : on la regarde avancer */
  function surveiller(c) { if (verif) return; const t = c.currentTime; verif = setTimeout(() => { verif = 0; if (ctx !== c || document.hidden || c.currentTime > t) return; perime = true; d.coupe(); aide('horloge'); }, 2500); }

  /* Premier toucher : un échantillon vide ouvre le son, puis l'horloge se repose si rien ne sert */
  function reveil() {
    if (d.cadre) return; lecteur();
    if (!ctx) { const c = creer(), s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0); relancer(c); setTimeout(() => { if (ctx === c && !utile && c.state === 'running') c.suspend().catch(() => {}); }, 1500); } else if (utile) relancer(ctx);
  }
  for (const e of ['touchend', 'click', 'keydown']) addEventListener(e, reveil, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) relire = true; else if (ctx && utile && d.occupe()) relancer(ctx); });

  /* Micro. La piste rend elle-même le réglage « lecteur de musique » quand on l'arrête. */
  const MICRO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  async function micro() {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(Error('micro'), { name: 'NotSupportedError' });
    prises++; muet?.pause(); lecteur(); let rendu = false; const rendre = () => { if (rendu) return; rendu = true; prises--; if (A.IOS) perime = true; lecteur(); };
    try { const f = await navigator.mediaDevices.getUserMedia({ audio: MICRO }); if (A.IOS) perime = true; for (const t of f.getTracks()) { const stop = t.stop.bind(t); t.stop = () => { stop(); rendre(); }; t.addEventListener('ended', rendre); } return f; } catch (e) { rendre(); throw e; }
  }
  const motMicro = e => { const n = e?.name;
    if (n === 'NotFoundError') return 'Aucun micro trouvé.';
    if (n === 'NotReadableError' || n === 'AbortError') return 'Le micro est déjà pris par une autre application ou un appel. Ferme-la, puis recommence.';
    if (window.claude?.use) return A.IOS ? 'Micro indisponible ici. Ouvre NpBeat dans Safari plutôt que dans l’application Claude, puis autorise le micro.' : 'Micro indisponible ici. Ouvre NpBeat dans Chrome plutôt que dans l’application Claude, puis autorise le micro.';
    if (n === 'NotAllowedError' || n === 'SecurityError') return A.IOS ? 'Le micro est refusé. Ouvre Réglages, puis Safari (dans Apps), puis Microphone, choisis Autoriser, puis recommence.' : 'Le micro est refusé. Touche l’icône à gauche de l’adresse, autorise le micro, puis recommence.';
    return 'Le micro ne répond pas dans ce navigateur.'; };

  /* Lecture d'un titre. recharger : remet le son en place juste avant, car un iPhone peut le perdre quand l'application installée est rouverte (défaut WebKit 295518) */
  function jouer(a, recharger) {
    lecteur(); if (relire && A.IOS && A.INSTALLEE && !d.cadre) recharger(); relire = false; const moi = ++essai;
    a.play().then(() => { if (d.cadre) return; const t = a.currentTime; setTimeout(() => { if (moi !== essai || a.paused || a.ended || document.hidden || a.currentTime !== t) return; a.pause(); relire = true; aide('fige'); }, 6000); /* un appareil lent peut mettre quelques secondes à partir */ },
      e => { if (moi !== essai || e?.name === 'AbortError') return; aide(e?.name === 'NotAllowedError' ? 'refus' : 'fichier'); });
  }

  const POURQUOI = { refus: 'Le navigateur a bloqué le son. Par sécurité, il attend un geste de ta part.', fige: 'La lecture est lancée, mais le son n’avance pas. Un appel ou une autre application le garde peut-être.', horloge: 'L’appareil ne laisse pas sortir le son de NpBeat pour le moment. Un appel ou une autre application le garde peut-être.', fichier: 'Ce navigateur n’arrive pas à lire le son de ce titre. Les accords restent utilisables.' };
  function etapes() {
    if (A.IOS) { const q = A.IPAD ? 'l’iPad' : 'l’iPhone'; return ['Monte le volume avec les boutons de ' + q + ' pendant que le son joue.', 'Si des écouteurs ou une enceinte Bluetooth sont reliés, le son sort chez eux. Coupe le Bluetooth pour vérifier.', 'Termine l’appel en cours et ferme les autres applications qui jouent du son.', ...(ancien ? ['Désactive le mode silencieux : ta version d’iOS peut encore couper les clics et l’accordeur.'] : []), A.INSTALLEE ? 'Ferme NpBeat complètement, puis rouvre-le depuis son icône. Si rien ne change, redémarre ' + q + '.' : 'Recharge la page. Si rien ne change, redémarre ' + q + '.']; }
    if (A.ANDROID) return ['Monte le volume « Multimédia », pas celui de la sonnerie.', 'Si une enceinte ou des écouteurs Bluetooth sont reliés, le son sort chez eux.', A.nom === 'firefox' ? 'Touche le cadenas à gauche de l’adresse, puis autorise la lecture automatique avec le son.' : 'Touche l’icône à gauche de l’adresse, puis Autorisations, et vérifie que le son est autorisé.', 'Ferme l’appel ou l’autre application qui joue du son, puis recharge NpBeat.'];
    return ['Vérifie le volume de l’ordinateur et la sortie choisie : casque, enceinte ou écran.', A.nom === 'firefox' ? 'Clique sur l’icône de lecture automatique à gauche de l’adresse, puis choisis « Autoriser l’audio et la vidéo ».' : A.nom === 'safari' ? 'Menu Safari, Réglages pour ce site web, Lecture automatique : choisis « Autoriser toute lecture automatique ».' : 'Fais un clic droit sur l’onglet : s’il propose de réactiver le son du site, choisis-le.', 'Recharge la page.'];
  }
  function aide(r) {
    d.sheet(POURQUOI[r] ? 'Le son ne sort pas' : 'Pas de son ?', `${POURQUOI[r] ? `<p class="sonp" role="alert">${POURQUOI[r]}</p>` : '<p class="sonp">Joue une note d’essai, puis suis ces étapes si tu n’entends rien.</p>'}<p class="pf">${r === 'refus' || r === 'fige' ? '<button class="btn main" data-a="sonre">Relancer la lecture</button><button class="btn" data-a="sontest">Jouer une note d’essai</button>' : '<button class="btn main" data-a="sontest">Jouer une note d’essai</button>'}</p><p class="note" id="sonr" role="status"></p><h3>À vérifier</h3><ol class="sone">${etapes().map(x => `<li>${x}</li>`).join('')}</ol>`);
  }
  /* Une note par la voie des titres, puis une par celle du métronome */
  async function tester() {
    const dit = t => { const e = document.getElementById('sonr'); if (e) e.textContent = t; }, c = ac(), t0 = c.currentTime, a = petit(440, .7); dit('Deux notes partent…');
    let un = false; try { await a.play(); await new Promise(r => setTimeout(r, 800)); un = a.currentTime > .2 || a.ended; } catch {}
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.value = 659; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.3, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + .7); o.connect(g).connect(c.destination); o.start(t); o.stop(t + .75); await new Promise(r => setTimeout(r, 800));
    URL.revokeObjectURL(a.src); const deux = c.currentTime > t0; dit(un && deux ? 'NpBeat a bien joué les deux notes. Si tu n’as rien entendu, c’est l’appareil qui est muet : suis les étapes.' : un || deux ? 'Une seule des deux notes est partie. Suis les étapes, puis recommence.' : 'L’appareil a bloqué les deux notes. Suis les étapes, puis recommence.'); return [un, deux];
  }
  return { ac, micro, motMicro, jouer, aide, tester, get etat() { return { ctx: ctx?.state, prises, session: navigator.audioSession?.type }; } };
};
