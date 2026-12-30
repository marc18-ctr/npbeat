// Page qui réunit le lecteur YouTube officiel et le panneau NpBeat.
// La vidéo reste chez YouTube. Le micro sert seulement à calculer les accords, rien n'est enregistré ni envoyé.
(() => {
  const $ = i => document.getElementById(i), SR = 22050, MAX = 900;
  const ytId = u => (u.trim().match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})(?![\w-])/) || u.trim().match(/^([\w-]{11})$/))?.[1];
  let yt = null, api = null, id = null, title = '', ready = false, waiting = null, learn = null, msg = '';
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
    state();
  }
  const send = (m, tr) => ready && $('p').contentWindow.postMessage({ npbeat: 1, ...m }, location.origin, tr || []);
  const state = () => send({ t: 'state', id, title: title || 'Vidéo YouTube', time: now(), paused: !playing, rate, dur, ad: false, live: dur > MAX, learning: !!learn, cover: learn ? learn.filled / learn.x.length : 0, heard: learn ? learn.filled * learn.v / SR : 0, cal: !!learn?.y, msg });

  function loadApi() {
    return api ??= new Promise((ok, ko) => { window.onYouTubeIframeAPIReady = ok; const s = document.createElement('script'); s.src = window.YT_API || 'https://www.youtube.com/iframe_api'; s.onerror = () => { api = null; ko(); }; document.head.append(s); });
  }
  const ERR = { 2: 'Ce lien n’est pas valide.', 100: 'Cette vidéo n’existe plus ou est privée.', 101: 'L’auteur de cette vidéo interdit de la lire hors de YouTube.', 150: 'L’auteur de cette vidéo interdit de la lire hors de YouTube.' };
  async function open(v, g) {
    id = v; title = ''; dur = 0; est = 0; last = -1; playing = false; msg = ''; $('msg').textContent = '';
    $('home').hidden = true; $('play').hidden = false; waiting = g || null;
    if (!$('p').src) $('p').src = 'lecteur/panel.html'; else if (waiting) send({ t: 'grid', g: waiting });
    try { localStorage.derniere = v; } catch {}
    try { await loadApi(); } catch { home('YouTube ne répond pas. Vérifie ta connexion.'); return; }
    if (id !== v) return;
    if (yt?.loadVideoById) { yt.cueVideoById(v); return; }
    yt = new YT.Player('yt', { videoId: v, playerVars: { playsinline: 1, rel: 0, origin: location.origin }, events: { onError: e => home(ERR[e.data] || 'YouTube n’a pas pu lire cette vidéo.'), onStateChange: poll } });
  }
  async function home(t) {
    stop(); try { yt?.pauseVideo?.(); } catch {} id = null; state();
    $('play').hidden = true; $('home').hidden = false; $('msg').textContent = t || ''; history.replaceState(null, '', location.pathname);
    const a = await songs(); $('list').innerHTML = a.length ? '<h2>Tes chants</h2>' : '';
    for (const s of a) { const b = document.createElement('button'), m = document.createElement('small'); b.textContent = s.title; m.textContent = Math.floor(s.dur / 60) + ':' + String(Math.floor(s.dur % 60)).padStart(2, '0'); b.append(m); b.onclick = () => open(s.yt); $('list').append(b); }
  }
  const songs = () => new Promise(r => { const q = indexedDB.open('grille', 1); q.onupgradeneeded = () => q.result.createObjectStore('songs', { keyPath: 'id' }); q.onerror = () => r([]); q.onsuccess = () => { const g = q.result.transaction('songs').objectStore('songs').getAll(); g.onerror = () => r([]); g.onsuccess = () => { q.result.close(); r(g.result.filter(s => s.yt).sort((a, b) => b.at - a.at)); }; }; });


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
  /* Écoute par le micro pendant que la vidéo joue, à vitesse normale ou à ×1,5 */
  async function start(v = 1) {
    if (learn || !yt) return; msg = '';
    if (!dur) { yt.playVideo(); setTimeout(start, 700, v); return; }
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch { send({ t: 'pcmno' }); return; }
    const ctx = new AudioContext(), n = Math.ceil(dur * SR / v), L = learn = { id, dur, x: new Float32Array(n), seen: new Uint8Array(Math.ceil(n / 256)), filled: 0, ctx, stream, title, v };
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
      next += m; if (L.filled > n * .985) finish();
    };
    yt.setPlaybackRate(v); yt.unMute?.(); yt.setVolume?.(100); yt.seekTo(0, true); yt.playVideo();
    setTimeout(() => { if (learn === L && !playing && L.filled < SR) msg = 'Touche lecture sur la vidéo pour démarrer.'; }, 2500);
  }
  function stop() { if (!learn) return; const L = learn; learn = null; msg = ''; L.proc && (L.proc.onaudioprocess = null, L.proc.disconnect()); L.stream.getTracks().forEach(t => t.stop()); L.ctx.close(); L.lock?.release?.().catch(() => {}); clearTimeout(L.to); yt?.setPlaybackRate?.(1); }
  function finish() {
    const L = learn; if (!L || L.y) return; if (L.v === 1 || L.filled * L.v < 20 * SR) return done();
    L.y0 = loud(L); L.y = new Float32Array(5 * SR); L.yn = 0; yt.setPlaybackRate(1); yt.seekTo(Math.max(0, L.y0 - .6), true); yt.playVideo(); L.to = setTimeout(done, 13000);
  }
  function done() {
    const L = learn; if (!L) return; const enough = L.filled * L.v > 20 * SR, d = L.y && L.yn > 2.5 * SR ? align(L.x, L.v, L.y.subarray(0, Math.min(L.yn, L.y.length)), L.y0) : null; stop(); if (d) shift(L, d); yt.pauseVideo(); if (!enough) return; yt.seekTo(0, true); yt.pauseVideo(); est = 0; at = performance.now();
    let pk = 0; for (let i = 0; i < L.x.length; i++) pk = Math.max(pk, Math.abs(L.x[i])); if (pk > 1e-4) for (let i = 0; i < L.x.length; i++) L.x[i] *= .9 / pk;
    send({ t: 'pcm', id: L.id, title: L.title || 'Vidéo YouTube', dur: L.dur, v: L.v, buf: L.x.buffer }, [L.x.buffer]);
  }

  addEventListener('message', async e => {
    if (e.source !== $('p').contentWindow || e.origin !== location.origin || !e.data?.npbeat) return;
    const { a, v: x } = e.data;
    if (a === 'ready') { ready = true; if (waiting) send({ t: 'grid', g: waiting }); state(); return; }
    if (a === 'gridok') { waiting = null; return; }
    if (a === 'share') { if (navigator.share) navigator.share({ title: x.t, url: x.l }).catch(() => {}); return; }
    if (!yt?.playVideo) return;
    if (a === 'learn') start(x === 1.5 ? 1.5 : 1);
    else if (a === 'analyse') finish();
    else if (learn) return;
    else if (a === 'play') yt.playVideo();
    else if (a === 'pause') yt.pauseVideo();
    else if (a === 'seek' && Number.isFinite(x)) { est = Math.max(0, x); at = performance.now(); yt.seekTo(est, true); }
    else if (a === 'rate' && x >= .25 && x <= 2) yt.setPlaybackRate(x);
  });
  $('f').onsubmit = e => { e.preventDefault(); const t = $('u').value.trim(), g = t.split('#g=')[1]; if (g) return fromGrid(g); const v = ytId(t); v ? open(v) : $('msg').textContent = 'Ce lien n’est pas celui d’une vidéo YouTube.'; };
  $('back').onclick = () => home();
  /* Le lien contient la grille compressée ; on y lit l'identifiant de la vidéo, le panneau vérifie le reste */
  async function fromGrid(g) {
    try { const u = Uint8Array.from(atob(g.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), j = JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()); if (!/^[\w-]{11}$/.test(j.yt)) throw 0; open(j.yt, g); }
    catch { home('Ce lien de grille est incomplet. Copie-le à nouveau en entier.'); }
  }
  function route() { const g = location.hash.match(/^#g=([\w-]+)$/)?.[1], v = ytId('?v=' + (new URLSearchParams(location.search).get('v') || '')) || ytId(['url', 'text'].map(k => new URLSearchParams(location.search).get(k) || '').join(' ')); g ? fromGrid(g) : v ? open(v) : home(); }
  addEventListener('hashchange', route); setInterval(poll, 100); route();
})();
