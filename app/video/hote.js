// Page qui réunit le lecteur YouTube officiel et le panneau NpBeat.
// La vidéo reste chez YouTube. Le micro sert seulement à calculer les accords, rien n'est enregistré ni envoyé.
(() => {
  const $ = i => document.getElementById(i), SR = 22050, MAX = 900;
  const ytId = u => (u.trim().match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})(?![\w-])/) || u.trim().match(/^([\w-]{11})$/))?.[1];
  let yt = null, api = null, id = null, title = '', ready = false, waiting = null, learn = null, msg = '';
  /* File : les vidéos d'un programme, l'une après l'autre. Elle reste sur l'appareil, donc une écoute interrompue reprend où elle en était. */
  const FILE = 'npbeat-file', APPLI = window.NPBEAT_APPLI || '', DONNE = 90; let F = null, micro = null, lance = 0;
  let last = -1, est = 0, at = 0, playing = false, rate = 1, dur = 0;

  /* Horloge : YouTube donne la position par à-coups, on lisse entre deux mesures */
  const now = () => playing ? est + (performance.now() - at) / 1000 * rate : est;
  function poll() {
    if (!yt?.getCurrentTime) return;
    const s = yt.getPlayerState?.(), c = yt.getCurrentTime() || 0, r = yt.getPlaybackRate?.() || 1, p = s === 1, n = now();
    dur = yt.getDuration?.() || dur; title = yt.getVideoData?.()?.title || title;
    if (c !== last || p !== playing || r !== rate) {
      const e = c - n; est = !p || !playing || Math.abs(e) > .3 ? c : n + e * .25; at = performance.now(); last = c; playing = p; rate = r;
    }
    if (learn && s === 0 && !learn.y) finish();
    veille(p);
    state();
  }
  const send = (m, tr) => ready && $('p').contentWindow.postMessage({ npbeat: 1, ...m }, location.origin, tr || []);
  const state = () => send({ t: 'state', id, title: title || 'Vidéo YouTube', time: now(), paused: !playing, rate, dur, ad: false, live: dur > MAX, learning: !!learn, file: etat(), cover: learn ? learn.filled / learn.x.length : 0, heard: learn ? learn.filled * learn.v / SR : 0, cal: !!learn?.y, msg, vw: $('v').offsetWidth, vh: $('v').offsetHeight });

  function loadApi() {
    return api ??= new Promise((ok, ko) => { window.onYouTubeIframeAPIReady = ok; const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { api = null; ko(); }; document.head.append(s); });
  }
  const ERR = { 2: 'Ce lien n’est pas valide.', 100: 'Cette vidéo n’existe plus ou est privée.', 101: 'L’auteur de cette vidéo interdit de la lire hors de YouTube.', 150: 'L’auteur de cette vidéo interdit de la lire hors de YouTube.' };
  async function open(v, g) {
    id = v; title = ''; dur = 0; est = 0; last = -1; playing = false; msg = ''; $('msg').textContent = '';
    $('home').hidden = true; $('play').hidden = false; waiting = g || null;
    if (!$('p').src) $('p').src = 'lecteur/panel.html'; else if (waiting) send({ t: 'grid', g: waiting });
    try { localStorage.derniere = v; } catch {}
    try { await loadApi(); } catch { home('YouTube ne répond pas. Vérifie ta connexion.'); return; }
    if (id !== v) return;
    if (yt?.loadVideoById) { yt.cueVideoById(v); if (F?.marche) ecouter(v); return; }
    yt = new YT.Player('yt', { videoId: v, playerVars: { playsinline: 1, rel: 0, origin: location.origin }, events: { onReady: () => F?.marche && ecouter(id), onError: e => { const m = ERR[e.data] || 'YouTube n’a pas pu lire cette vidéo.'; F?.marche ? suivant(m) : home(m); }, onStateChange: poll } });
  }
  /* ---- File d'écoute ---- */
  const garde = () => { try { F ? localStorage.setItem(FILE, JSON.stringify({ ...F, marche: 0 })) : localStorage.removeItem(FILE); } catch {} };
  const propre = o => { const vus = new Set(), q = (Array.isArray(o?.q) ? o.q : []).filter(x => Array.isArray(x) && /^[\w-]{11}$/.test(x[0]) && !vus.has(x[0]) && vus.add(x[0])).slice(0, 40).map(([v, t]) => [v, String(t ?? '').slice(0, 80)]); return q.length ? { nom: String(o.nom ?? '').slice(0, 80), q, ok: (Array.isArray(o.ok) ? o.ok : []).filter(v => vus.has(v)), non: (Array.isArray(o.non) ? o.non : []).filter(x => Array.isArray(x) && vus.has(x[0])).map(x => [x[0], String(x[1]).slice(0, 160)]) } : null; };
  const reste = () => F ? F.q.filter(([v]) => !F.ok.includes(v) && !F.non.some(x => x[0] === v)) : [], titreF = v => F.q.find(x => x[0] === v)?.[1] || 'Vidéo';
  const etat = () => { if (!F) return null; const R = reste(), c = F.q.find(x => x[0] === id); return { nom: F.nom, n: F.q.length, fait: F.q.length - R.length, t: c?.[1] || title, marche: F.marche ? 1 : 0, ici: R.some(x => x[0] === id) ? 1 : 0, fin: R.length ? 0 : 1, non: F.non.map(([v, m]) => [titreF(v), m]), ids: F.ok, stop: F.stop || '', appli: APPLI ? 1 : 0 }; };
  /* Les chants qui ont déjà leur grille sur cet appareil ne sont pas réécoutés */
  async function dejaPrets() { const A = new Set((await songs()).map(s => s.yt)); for (const [v] of F.q) if (A.has(v) && !F.ok.includes(v)) { F.ok.push(v); F.non = F.non.filter(x => x[0] !== v); } }
  async function ouvrirFile(o) { F = propre(o); if (!F) return home('Cette liste de chants est incomplète. Relance-la depuis NpBeat.'); await dejaPrets(); garde(); history.replaceState(null, '', location.pathname); open((reste()[0] || F.q.at(-1))[0]); }
  async function go() {
    if (!F) return; F.stop = ''; if (!reste().length) return state();
    try { micro ??= await navigator.mediaDevices.getUserMedia(MICRO); } catch { F.stop = 'Le micro est refusé. Autorise-le dans les réglages du site, puis touche Reprendre.'; return state(); }
    F.marche = 1; const v = reste()[0][0]; v === id ? ecouter(v) : open(v);
  }
  function ecouter(v) { if (!F?.marche || v !== id || learn) return; lance = performance.now(); start(1.5); }
  function pauseFile(m = '') { if (!F) return; F.marche = 0; F.stop = m; lance = 0; stop(); try { yt?.pauseVideo?.(); } catch {} coupeMicro(); garde(); state(); }
  const coupeMicro = () => { micro?.getTracks().forEach(t => t.stop()); micro = null; };
  function suivant(raison) {
    if (!F?.marche) return; stop(); lance = 0; if (raison) F.non.push([id, raison]); else if (!F.ok.includes(id)) F.ok.push(id); garde();
    const R = reste(); if (!R.length) { F.marche = 0; coupeMicro(); try { yt?.pauseVideo?.(); } catch {} return state(); } open(R[0][0]);
  }
  /* Une vidéo qui n'avance plus ne doit pas bloquer les suivantes. Si l'écran s'est éteint, la file attend au lieu d'écarter le chant. */
  function veille(p) { if (!F?.marche || !lance) return; if (p || learn?.y) { lance = performance.now(); return; } if (document.hidden) return pauseFile('L’écran s’est éteint ou tu as changé d’application. Touche Reprendre.'); if (dur > MAX) return suivant('plus de 15 minutes'); if (performance.now() - lance > DONNE * 1000) suivant('la vidéo n’a pas démarré'); }

  async function home(t) {
    stop(); try { yt?.pauseVideo?.(); } catch {} id = null; state();
    $('play').hidden = true; $('home').hidden = false; $('msg').textContent = t || ''; history.replaceState(null, '', location.pathname);
    const a = await songs(); $('list').innerHTML = a.length ? '<h2>Tes chants</h2>' : ''; const R = reste(); $('suite').hidden = !R.length; if (R.length) $('sn').textContent = (F.nom ? F.nom + ' : ' : '') + (F.q.length - R.length) + ' sur ' + F.q.length + (F.q.length - R.length > 1 ? ' prêts' : ' prêt');
    for (const s of a) { const b = document.createElement('button'), m = document.createElement('small'); b.textContent = s.title; m.textContent = Math.floor(s.dur / 60) + ':' + String(Math.floor(s.dur % 60)).padStart(2, '0'); b.append(m); b.onclick = () => open(s.yt); $('list').append(b); }
  }
  /* Sans numéro de version : la base est ouverte telle que le panneau l'a rangée. Si elle n'existe pas encore, on ne la crée pas. */
  const songs = () => new Promise(r => { const q = indexedDB.open('grille'); q.onupgradeneeded = () => q.transaction.abort(); q.onerror = () => r([]); q.onsuccess = () => { const g = q.result.transaction('songs').objectStore('songs').getAll(); g.onerror = () => r([]); g.onsuccess = () => { q.result.close(); r(g.result.filter(s => s.yt).sort((a, b) => b.at - a.at)); }; }; });


  // Recalage : retrouve dans l'écoute rapide x (vitesse v) un court passage y réécouté à vitesse normale à partir de t0. Rend l'écart en secondes, ou null.
  function align(x, v, y, t0) {
    const env = (a, w, n, z) => { const e = new Float32Array(n), o = new Float32Array(n); for (let i = 0; i < n; i++) { const p = Math.round(z + i * w), q = Math.round(p + w); let s = 0; for (let k = p; k < q; k++) s += (a[k] || 0) ** 2; e[i] = Math.log(1e-7 + s / (q - p || 1)); o[i] = i ? Math.max(0, e[i] - e[i - 1]) : 0; } let m = 0; for (const c of o) m += c / n; return o.map(c => c - m); };
    const D = .005, R = 160, w = D * SR, n = Math.floor(y.length / w), B = env(y, w, n, 0), A = env(x, w / v, n + 2 * R, (t0 - R * D) * SR / v); let b = 0, bi = 0, nb = 0; for (const c of B) nb += c * c;
    for (let d = 0; d <= 2 * R; d++) { let s = 0, e = 1e-9; for (let i = 0; i < n; i++) { s += A[i + d] * B[i]; e += A[i + d] ** 2; } s /= Math.sqrt(e * nb) || 1; if (s > b) { b = s; bi = d; } }
    return b > .3 ? (bi - R) * D : null;
  }
  // Passage le plus fort de l'écoute, pour s'y recaler
  function loud(L) { const S = SR / L.v, n = Math.floor(L.x.length / S); let b = 0, bi = 0; for (let t = 2; t < n - 7; t++) { let e = 0; for (let k = Math.round(t * S); k < (t + 5) * S; k += 37) e += Math.abs(L.x[k]); if (e > b) { b = e; bi = t; } } return bi; }
  function shift(L, d) { const k = Math.round(d * SR / L.v), n = L.x.length; if (!k) return; const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = L.x[i + k] || 0; L.x = o; }
  /* Accords au fil de la musique : ce qui a été entendu part au panneau dès que son calcul d'avant est fini. Le début entier tant qu'il est court, puis les 45 dernières secondes, le début entier étant refait à chaque minute. */
  const DEBUT = 6, FEN = 45;
  function direct(L, k = 0) {
    for (;;) { let j = L.suite; const trou = L.suite ? 43 : 172; while (j < L.seen.length && j - L.suite < trou && !L.seen[j]) j++; if (!L.seen[j]) break; L.suite = j + 1; }
    if (F || L.part || L.y) return; const n = Math.min(L.suite * 256, L.x.length), s = n * L.v / SR; if (s < DEBUT || s < L.vu + L.pas) return;
    const tout = s < 60 || s >= L.plein + 60, a = tout ? 0 : Math.max(0, n - Math.round(FEN * SR / L.v)), x = L.x.slice(a, n); if (tout) L.plein = s;
    L.part = performance.now(); L.vu = s; send({ t: 'debut', id: L.id, title: L.title, dur: L.dur, v: L.v, de: a * L.v / SR, buf: x.buffer }, [x.buffer]);
  }
  /* Écoute par le micro pendant que la vidéo joue, à vitesse normale ou à ×1,5 */
  const MICRO = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
  async function start(v = 1) {
    if (learn || !yt || F?.marche && !reste().some(x => x[0] === id)) return; msg = '';
    if (!dur) { const i = id; yt.playVideo(); setTimeout(() => id === i && (!lance || F?.marche) && start(v), 700); return; }
    if (dur > MAX) return F?.marche ? suivant('plus de 15 minutes') : state();
    let stream; try { stream = F?.marche && micro ? micro : await navigator.mediaDevices.getUserMedia(MICRO); }
    catch { send({ t: 'pcmno' }); return; }
    const ctx = new AudioContext(), n = Math.ceil(dur * SR / v), L = learn = { id, dur, x: new Float32Array(n), seen: new Uint8Array(Math.ceil(n / 256)), filled: 0, suite: 0, vu: 0, pas: 1, plein: 0, part: 0, ctx, stream, title, v };
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream), lp = ctx.createBiquadFilter(), proc = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain(); lp.type = 'lowpass'; lp.frequency.value = 9500; mute.gain.value = 0; src.connect(lp); lp.connect(proc); proc.connect(mute); mute.connect(ctx.destination); L.proc = proc;
    try { L.lock = await navigator.wakeLock?.request('screen'); } catch {}
    let next = -1; const step = ctx.sampleRate / SR;
    proc.onaudioprocess = e => {
      if (learn !== L) return; const r = L.y ? 1 : v; if (!playing || Math.abs(rate - r) > .01) { next = -1; return; }
      const a = e.inputBuffer.getChannelData(0), m = Math.floor(a.length / step), t0 = (now() - (a.length / ctx.sampleRate + .03) * r) / r, X = L.y || L.x, z = L.y ? Math.round(L.y0 * SR) : 0, N = X.length;
      if (next < 0 || Math.abs(next / SR - t0) > .2) next = Math.round(t0 * SR);
      let pk = 0; for (let i = 0; i < m; i++) { const q = i * step, j = q | 0, f = q - j, y = a[j] * (1 - f) + a[Math.min(a.length - 1, j + 1)] * f, k = next + i - z; if (k >= 0 && k < N) X[k] = y; pk = Math.max(pk, Math.abs(y)); }
      if (L.y) { next += m; L.yn = next - z; if (L.yn >= N) done(); return; }
      L.pk = Math.max((L.pk || 0) * .97, pk); msg = L.filled > 5 * SR && L.pk < .004 ? 'Je n’entends presque rien. Monte le son et enlève les écouteurs.' : '';
      for (let k = Math.max(0, next) >> 8; k < Math.min(n, next + m) >> 8; k++) if (!L.seen[k]) { L.seen[k] = 1; L.filled = Math.min(n, L.filled + 256); }
      next += m; if (L.filled > n * .985) finish(); else direct(L);
    };
    yt.setPlaybackRate(v); yt.unMute?.(); yt.setVolume?.(100); yt.seekTo(0, true); yt.playVideo();
    setTimeout(() => { if (learn === L && !playing && L.filled < SR) msg = 'Touche lecture sur la vidéo pour démarrer.'; }, 2500);
  }
  function stop() { if (!learn) return; const L = learn; learn = null; msg = ''; L.proc && (L.proc.onaudioprocess = null, L.proc.disconnect()); if (L.stream !== micro) L.stream.getTracks().forEach(t => t.stop()); L.ctx.close(); L.lock?.release?.().catch(() => {}); clearTimeout(L.to); yt?.setPlaybackRate?.(1); }
  function finish() {
    const L = learn; if (!L || L.y) return; if (L.v === 1 || L.filled * L.v < 20 * SR) return done();
    L.y0 = loud(L); L.y = new Float32Array(5 * SR); L.yn = 0; yt.setPlaybackRate(1); yt.seekTo(Math.max(0, L.y0 - .6), true); yt.playVideo(); L.to = setTimeout(done, 13000);
  }
  function done() {
    const L = learn; if (!L) return; const enough = L.filled * L.v > 20 * SR, d = L.y && L.yn > 2.5 * SR ? align(L.x, L.v, L.y.subarray(0, Math.min(L.yn, L.y.length)), L.y0) : null; stop(); if (d) shift(L, d); yt.pauseVideo(); if (!enough) return F?.marche && suivant('trop court ou inaudible'); yt.seekTo(0, true); yt.pauseVideo(); est = 0; at = performance.now();
    let pk = 0; for (let i = 0; i < L.x.length; i++) pk = Math.max(pk, Math.abs(L.x[i])); if (pk > 1e-4) for (let i = 0; i < L.x.length; i++) L.x[i] *= .9 / pk;
    send({ t: 'pcm', id: L.id, title: L.title || 'Vidéo YouTube', dur: L.dur, v: L.v, buf: L.x.buffer }, [L.x.buffer]);
  }

  addEventListener('message', async e => {
    if (e.source !== $('p').contentWindow || e.origin !== location.origin || !e.data?.npbeat) return;
    const { a, v: x } = e.data;
    if (a === 'ready') { ready = true; if (waiting) send({ t: 'grid', g: waiting }); state(); return; }
    if (a === 'gridok') { waiting = null; return; }
    if (a === 'file') { if (x === 'go') go(); else if (x === 'stop') pauseFile(); else if (x === 'oublie') { const fini = F && !reste().length; pauseFile(); F = null; garde(); fini && APPLI ? location.href = APPLI : home(); } return; }
    if ((a === 'fait' || a === 'rate') && x === id) { suivant(a === 'rate' ? 'l’analyse n’a pas abouti' : ''); return; }
    if (F?.marche && ['learn', 'play', 'seek', 'rate'].includes(a)) return;
    if (a === 'share') { if (navigator.share) navigator.share({ title: x.t, url: x.l }).catch(() => {}); return; }
    if (!yt?.playVideo) return;
    if (a === 'debutok') { const L = learn; if (L?.part) { L.pas = Math.min(12, Math.max(1, (performance.now() - L.part) / 1000 * 1.2 * L.v)); L.part = 0; if (x === 'tout') L.plein = -60; } return; }
    if (a === 'learn') start(x === 1.5 ? 1.5 : 1);
    else if (a === 'analyse') finish();
    else if (learn) { if (!learn.y && a === 'play') yt.playVideo(); else if (!learn.y && a === 'pause') yt.pauseVideo(); }
    else if (a === 'play') yt.playVideo();
    else if (a === 'pause') yt.pauseVideo();
    else if (a === 'seek' && Number.isFinite(x)) { est = Math.max(0, x); at = performance.now(); yt.seekTo(est, true); }
    else if (a === 'rate' && x >= .25 && x <= 2) yt.setPlaybackRate(x);
  });
  $('f').onsubmit = e => { e.preventDefault(); const t = $('u').value.trim(), g = t.split('#g=')[1]; if (g) return fromGrid(g); const v = ytId(t); v ? open(v) : $('msg').textContent = 'Ce lien n’est pas celui d’une vidéo YouTube.'; };
  /* Posée dans l'application, la page y ramène d'un appui */
  if (APPLI) { for (const a of document.querySelectorAll('.retour')) { a.href = APPLI + '?ouvrir=titres'; a.hidden = false; a.onclick = () => { if (id) a.href = APPLI + '?chant=yt-' + id; }; } document.querySelector('#bar .logo').hidden = true; }
  $('back').onclick = () => { pauseFile(); home(); }; $('sgo').onclick = () => ouvrirFile(F); $('snon').onclick = () => { F = null; garde(); $('suite').hidden = true; };
  /* Le lien contient la grille compressée ; on y lit l'identifiant de la vidéo, le panneau vérifie le reste */
  async function fromGrid(g) {
    try { const j = JSON.parse(await NpCoffre.gonfler(g)); if (!/^[\w-]{11}$/.test(j.yt)) throw 0; open(j.yt, g); }
    catch { home('Ce lien de grille est incomplet. Copie-le à nouveau en entier.'); }
  }
  const lire64 = t => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
  try { F = propre(JSON.parse(localStorage.getItem(FILE) || 'null')); } catch {}
  function route() { if (location.hash.startsWith('#file=')) { let o = null; try { const f = location.hash.slice(6); if (/^[\w-]{1,20000}$/.test(f)) o = lire64(f); } catch {} return ouvrirFile(o); } const g = location.hash.match(/^#g=([\w-]+)$/)?.[1], v = ytId('?v=' + (new URLSearchParams(location.search).get('v') || '')) || ytId(['url', 'text'].map(k => new URLSearchParams(location.search).get(k) || '').join(' ')); g ? fromGrid(g) : v ? open(v) : home(); }
  addEventListener('hashchange', route); setInterval(poll, 100); route();
})();
