// Moteur audio de Grille : analyse (tempo, temps, accords, tonalité), transposition, synthèse.
// Tout tient dans une fonction pour pouvoir tourner dans la page, dans un worker ou dans Node.
function GrilleDSP() {
  const QUAL = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus4: [0, 5, 7], dim: [0, 3, 6],
    sus2: [0, 2, 7], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 2, 4, 7], '9': [0, 2, 4, 7, 10], m9: [0, 2, 3, 7, 10], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], aug: [0, 4, 8] };

  /* Deux trames réelles par transformée : la première dans la partie réelle, la seconde dans l'imaginaire, séparées ensuite par symétrie.
     Étages par quatre et facteurs rangés dans l'ordre de lecture. Mêmes valeurs que l'ancienne version à l'arrondi près (test/vitesse.js). */
  function makeFFT(n) {
    const bits = Math.log2(n), rev = new Uint32Array(n), S = [], one = bits & 1;
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
    for (let q = one ? 2 : 1; q < n; q *= 4) { const t = new Float64Array(6 * q); for (let k = 0; k < q; k++) for (let m = 1; m < 4; m++) { const a = 2 * Math.PI * m * k / (4 * q); t[6 * k + 2 * m - 2] = Math.cos(a); t[6 * k + 2 * m - 1] = Math.sin(a); } S.push([q, t]); }
    return (re, im) => {
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      if (one) for (let i = 0; i < n; i += 2) { const a = re[i], b = im[i], c = re[i + 1], d = im[i + 1]; re[i] = a + c; im[i] = b + d; re[i + 1] = a - c; im[i + 1] = b - d; }
      for (const [q, t] of S) for (let i = 0; i < n; i += 4 * q) for (let k = 0, w = 0; k < q; k++, w += 6) {
        const a = i + k, b = a + q, c = b + q, d = c + q; // rangement binaire : b porte le facteur 2k, c le facteur k, d le facteur 3k
        const br = re[b] * t[w + 2] + im[b] * t[w + 3], bi = im[b] * t[w + 2] - re[b] * t[w + 3], cr = re[c] * t[w] + im[c] * t[w + 1], ci = im[c] * t[w] - re[c] * t[w + 1], dr = re[d] * t[w + 4] + im[d] * t[w + 5], di = im[d] * t[w + 4] - re[d] * t[w + 5];
        const ar = re[a] + br, ai = im[a] + bi, er = re[a] - br, ei = im[a] - bi, fr = cr + dr, fi = ci + di, gr = cr - dr, gi = ci - di;
        re[a] = ar + fr; im[a] = ai + fi; re[c] = ar - fr; im[c] = ai - fi; re[b] = er + gi; im[b] = ei - gr; re[d] = er - gi; im[d] = ei + gr;
      }
    };
  }
  const hann = n => Float32Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / n));

  const trame = (x, s, N, w, o) => { if (s >= 0 && s + N <= x.length) for (let i = 0; i < N; i++) o[i] = x[s + i] * w[i]; else for (let i = 0; i < N; i++) o[i] = (x[s + i] || 0) * w[i]; };

  // Force des attaques, image par image (toutes bandes, et graves à part)
  function onsets(x, sr, prog, v = 1) { // v : vitesse de l'écoute (2 = son joué deux fois plus vite, même hauteur)
    const N = 1024, H = 256 / v, fft = makeFFT(N), w = hann(N), n = Math.max(1, Math.floor(x.length / H));
    const nb = 28, edge = Array.from({ length: nb + 1 }, (_, i) => Math.max(1, Math.round(40 * Math.pow(9000 / 40, i / nb) / sr * N)));
    for (let i = 1; i <= nb; i++) edge[i] = Math.max(edge[i], edge[i - 1] + 1);
    const env = new Float32Array(n), low = new Float32Array(n), re = new Float64Array(N), im = new Float64Array(N);
    let prev = new Float32Array(nb), cur = new Float32Array(nb);
    for (let f = 0; f < n; f++) {
      const two = f & 1; if (!two) { trame(x, Math.round(f * H) - N / 2, N, w, re); if (f + 1 < n) trame(x, Math.round((f + 1) * H) - N / 2, N, w, im); else im.fill(0); fft(re, im); }
      let sum = 0;
      for (let b = 0; b < nb; b++) {
        let e = 0; const hi = Math.min(edge[b + 1], N / 2);
        for (let k = edge[b]; k < hi; k++) { const m = N - k, p = two ? im[k] + im[m] : re[k] + re[m], q = two ? re[m] - re[k] : im[k] - im[m]; e += (p * p + q * q) / 4; }
        cur[b] = Math.log1p(20 * Math.sqrt(e)); const d = Math.max(0, cur[b] - prev[b]);
        sum += d; if (b < 6) low[f] += d;
      }
      env[f] = f ? sum : 0; [prev, cur] = [cur, prev];
      if (!(f % 2000)) prog(.05 + .35 * f / n);
    }
    const clean = a => { // retire la moyenne locale puis normalise
      const R = 40, out = new Float32Array(n); let acc = 0, sq = 0;
      const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + a[i];
      for (let i = 0; i < n; i++) { const l = Math.max(0, i - R), h = Math.min(n, i + R); out[i] = Math.max(0, a[i] - (pre[h] - pre[l]) / (h - l)); acc += out[i]; sq += out[i] * out[i]; }
      const sd = Math.sqrt(sq / n) || 1; for (let i = 0; i < n; i++) out[i] /= sd; return out;
    };
    return { env: clean(env), low: clean(low), fps: sr / H / v };
  }

  /* Tempo qui bouge (live, ralenti de fin, changement de partie) : cherche la durée du temps par fenêtres de 9 s, entre 3/4 et 4/3 du tempo général, sans saut brusque gratuit */
  function drift(env, fps, bpm) {
    const n = env.length, W = Math.round(9 * fps), hop = Math.round(1.5 * fps), P = fps * 60 / bpm, R = Array.from({ length: 41 }, (_, i) => Math.pow(4 / 3, (i - 20) / 20)), T = Math.max(1, Math.ceil(n / hop)), S = []; if (n < 7 * W) return null; // moins d’une minute : pas assez de preuves
    for (let t = 0; t < T; t++) { const a = Math.max(0, Math.min(n - W, t * hop - (W >> 1))), z = Math.min(n, a + W), ac = l => { let s = 0; for (let i = a + l; i < z; i++) s += env[i] * env[i - l]; return s / (z - a - l); }, v = R.map(r => { const l = P * r, i = Math.floor(l), f = l - i; return ac(i) * (1 - f) + ac(i + 1) * f + .6 * ac(Math.round(2 * l)) + .4 * ac(Math.round(4 * l)); }), mx = Math.max(...v) || 1; S.push(v.map(x => x / mx)); }
    let sc = S[0].slice(); const bk = []; for (let t = 1; t < T; t++) { const nx = [], b = []; for (let j = 0; j < 41; j++) { let m = -1e9, k = 0; for (let i = 0; i < 41; i++) { const v = sc[i] - Math.min(1.1, .06 * Math.abs(i - j)); if (v > m) { m = v; k = i; } } nx.push(m + S[t][j]); b.push(k); } sc = nx; bk.push(b); }
    let j = sc.indexOf(Math.max(...sc)); const p = new Array(T); for (let t = T - 1; t >= 0; t--) { p[t] = j; if (t) j = bk[t - 1][j]; }
    if (Math.max(...p) - Math.min(...p) < 2) return null; const cur = new Float32Array(n); for (let i = 0; i < n; i++) { const q = i / hop, a = Math.min(T - 1, q | 0), b = Math.min(T - 1, a + 1), f = q - a; cur[i] = P * (R[p[a]] * (1 - f) + R[p[b]] * f); } return cur;
  }

  // Tempos possibles : sommets de l'autocorrélation des attaques, et leurs multiples (moitié, double, 2/3, 3/4…)
  function pulses(env, fps) {
    const n = env.length, max = Math.min(n - 1, Math.ceil(fps * 60 / 40) * 4), ac = new Float32Array(max + 2);
    for (let l = 1; l <= max; l++) { let s = 0; for (let i = l; i < n; i++) s += env[i] * env[i - l]; ac[l] = s / (n - l); }
    const at = l => { const i = Math.floor(l), f = l - i; return i + 1 <= max ? ac[i] * (1 - f) + ac[i + 1] * f : 0; }, C = [], comb = b => { const l = fps * 60 / b; return at(l) + .6 * at(2 * l) + .4 * at(4 * l) + .2 * at(3 * l); };
    const V = []; for (let b = 42; b <= 216; b += .25) V.push([comb(b), b]);
    const pk = V.filter((v, i) => i && i < V.length - 1 && v[0] > V[i - 1][0] && v[0] >= V[i + 1][0]).sort((x, y) => y[0] - x[0]).slice(0, 8), top = pk[0]?.[0] || 1;
    const add = (b, near) => { if (b < 42 || b > 216) return; if (near) { let m = [-1, b]; for (const v of V) if (Math.abs(v[1] / b - 1) < .03 && v[0] > m[0]) m = v; b = m[1]; } if (!C.some(c => Math.abs(c.b / b - 1) < .03)) C.push({ b, c: comb(b) / top, dt: Math.log2(at(fps * 60 / b) / (at(2 * fps * 60 / b / 3) + at(4 * fps * 60 / b / 3) + 1e-6) + .1) }); };
    for (const p of pk) add(p[1]); for (const p of pk.slice(0, 3)) for (const m of [2, .5, 1.5, 2 / 3, 4 / 3, .75, 3, 1 / 3]) add(p[1] * m, 1);
    return C;
  }
  // Indices d'un tempo : attaques et graves sur le temps, entre les temps et aux tiers, changements d'harmonie sur le temps et sur la mesure
  function clues(beats, c, o, hn) {
    const mx = (a, f, w) => { let m = 0; for (let i = f - w; i <= f + w; i++) if (a[i] > m) m = a[i]; return m; }, n = beats.length - 1, avg = (a, fps, ph, w) => { let s = 0; for (let i = 0; i < n; i++) s += mx(a, Math.round((beats[i] + ph * (beats[i + 1] - beats[i])) * fps), w); return s / n; };
    const e0 = o.m0 ??= (() => { let s = 0, k = 0; for (let i = 0; i < o.env.length; i += 5) { s += mx(o.env, i, 2); k++; } return s / k || 1; })(), l0 = o.ml ??= (() => { let s = 0, k = 0; for (let i = 0; i < o.low.length; i += 5) { s += mx(o.low, i, 2); k++; } return s / k || 1; })(), h0 = o.mh ??= hn.v.reduce((a, b) => a + b, 0) / hn.v.length || 1;
    const E = p => Math.log2(avg(o.env, o.fps, p, 2) / e0 + .2), L = p => Math.log2(avg(o.low, o.fps, p, 2) / l0 + .2), h = beats.map(t => mx(hn.v, Math.round(t * hn.fps), 1) / h0), bar = m => { let b = 0; for (let p = 0; p < m; p++) { let s = 0, k = 0; for (let i = p; i < h.length; i += m) { s += h[i]; k++; } b = Math.max(b, s / (k || 1)); } return b; };
    const e = [0, .5, .25, .75, 1 / 3, 2 / 3].map(E), hh = h.reduce((a, b) => a + b, 0) / h.length, hf = (() => { let s = 0; for (let i = 0; i < n; i++) s += mx(hn.v, Math.round((beats[i] + beats[i + 1]) / 2 * hn.fps), 1) / h0; return s / n; })(), lt = Math.log2(c.b / 100);
    let sd = 0; const P = 60 / c.b; for (let i = 0; i < n; i++) sd += Math.abs((beats[i + 1] - beats[i]) / P - 1);
    return [c.c, lt, lt * lt, e[0], e[1], Math.max(e[2], e[3]), Math.min(e[4], e[5]), Math.max(e[4], e[5]), L(0), L(.5), hh, hf, bar(2), bar(3), bar(4), sd / n * 10, Math.max(0, lt - .5), Math.max(0, -lt - .3)];
  }
  // Nouveauté harmonique : distance entre les notes entendues juste avant et juste après
  function novelty(sp) {
    const n = sp.high.length, fps = sp.sv / sp.H, C = Array.from({ length: n }, (_, f) => { const c = new Float32Array(12); for (const q of [sp.high[f], sp.low[f]]) for (let i = 0; i < q.length; i += 2) c[((Math.round(q[i] - sp.tune) % 12) + 12) % 12] += Math.sqrt(q[i + 1]); return c; }), W = Math.max(2, Math.round(.45 * fps)), v = new Float32Array(n);
    for (let f = 1; f < n - 1; f++) { const a = new Float32Array(12), b = new Float32Array(12); for (let k = 0; k < W; k++) for (let p = 0; p < 12; p++) { a[p] += C[f - 1 - k]?.[p] || 0; b[p] += C[f + 1 + k]?.[p] || 0; } let s = 0, u = 0, w = 0; for (let p = 0; p < 12; p++) { s += a[p] * b[p]; u += a[p] * a[p]; w += b[p] * b[p]; } v[f] = u * w > 0 ? 1 - s / Math.sqrt(u * w) : 0; }
    return { v, fps };
  }

  function track(env, fps, bpm, cur) { // cur : durée du temps à chaque image, quand le tempo varie
    const P = fps * 60 / bpm, n = env.length, sc = new Float32Array(n), from = new Int32Array(n).fill(-1), A = 90;
    const lo = Math.round(P * .6), hi = Math.round(P * 1.6), pen = new Float32Array(hi + 1);
    for (let d = lo; d <= hi; d++) pen[d] = -A * Math.pow(Math.log(d / P), 2);
    for (let t = 0; t < n; t++) {
      let b = 0, bi = -1;
      if (cur) { const p = cur[t], z = Math.min(t, Math.round(p * 1.45)); for (let d = Math.round(p * .7); d <= z; d++) { const g = Math.log(d / p), v = sc[t - d] - A * g * g; if (v > b) { b = v; bi = t - d; } } }
      else for (let d = lo; d <= hi && d <= t; d++) { const v = sc[t - d] + pen[d]; if (v > b) { b = v; bi = t - d; } }
      const e = .5 * env[t] + .25 * ((env[t - 1] || 0) + (env[t + 1] || 0));
      sc[t] = e + b; from[t] = bi;
    }
    let t = n - 1, b = -1; for (let i = Math.max(0, n - Math.round(P * 1.5)); i < n; i++) if (sc[i] > b) { b = sc[i]; t = i; }
    const out = []; while (t >= 0) { out.push(t / fps); t = from[t]; }
    out.reverse();
    // complète le début si la chaîne démarre tard, puis lisse la gigue
    while (out.length > 1 && out[0] - 60 / bpm > -.03) out.unshift(Math.max(0, out[0] - 60 / bpm));
    return out.map((v, i) => { const l = Math.max(0, i - 2), h = Math.min(out.length - 1, i + 2), k = Math.min(i - l, h - i); let s = 0; for (let j = i - k; j <= i + k; j++) s += out[j]; return s / (2 * k + 1); });
  }

  // Compare les tempos possibles. Poids appris par eval/apprendre/tempo.py sur le lot de réglage (docs/EVALUATION.md)
  function grid(o, sp, voulu) {
    const hn = novelty(sp), out = [];
    const cand = voulu ? [.985, 1, 1.015].map(f => ({ b: voulu.bpm * f, c: 1, dt: 0 })) : pulses(o.env, o.fps); for (const c of cand) { const tr = track(o.env, o.fps, c.b); if (tr.length < 6) continue; for (const beats of [tr, tr.slice(1).map((t, i) => (t + tr[i]) / 2)]) { const f = clues(beats, c, o, hn); for (const div of voulu?.div ? [voulu.div] : [2, 3]) { const w = TW[div]; let s = w[f.length] - 3 * Math.max(0, Math.log2(c.b / 140)); f.forEach((v, i) => s += v * w[i]); out.push({ b: c.b, div, beats, f, s }); } } }
    out.sort((a, b) => b.s - a.s); const z = out.reduce((a, c) => a + Math.exp(c.s - out[0].s), 0); out.forEach(c => c.p = Math.exp(c.s - out[0].s) / z); return { L: out, hn };
  }
  const TW = { 2: [3.9619, 1.6405, -0.9294, 0.1188, -0.1912, -0.8421, -0.6318, -0.5497, 0.8314, 0.2175, 0.3054, -0.5798, -0.7047, 0.8846, 2.4589, -3.1879, -2.8694, -0.7934, -3.7042], 3: [4.2977, 0.9592, -1.2636, 0.2125, -0.7089, -0.8211, 0.5058, -0.0183, 0.8928, -0.571, 1.079, -2.3952, 0.5265, 0.4912, 1.6594, -2.6193, -2.7856, -0.7947, -4.6335] };

  // Spectre par demi-ton de chaque demi-temps, puis séparation notes / harmoniques (moindres carrés positifs)
  const LO = 28, HI = 100, HARM = [[0, 1], [12, .62], [19, .45], [24, .33], [28, .25], [31, .18], [34, .13], [36, .1]];
  function spectrum(x, sr, prog, v = 1) {
    const H = 1024 / v, sv = sr / v, peaks = (N, k0, k1, every) => {
      const fft = makeFFT(N), w = hann(N), n = Math.ceil(x.length / H), re = new Float64Array(N), im = new Float64Array(N), mag = new Float32Array(N / 2), out = new Array(n);
      for (let f = 0; f < n; f++) {
        if (f % every) { out[f] = out[f - 1]; continue; }
        const two = f / every & 1; if (!two) { trame(x, Math.round(f * H) - N / 2, N, w, re); if (f + every < n) trame(x, Math.round((f + every) * H) - N / 2, N, w, im); else im.fill(0); fft(re, im); }
        for (let k = k0 - 1; k <= k1; k++) { const m = N - k, p = two ? im[k] + im[m] : re[k] + re[m], q = two ? re[m] - re[k] : im[k] - im[m]; mag[k] = Math.sqrt(p * p + q * q) / N; }
        const pk = [];
        for (let k = k0; k < k1; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > 2e-5) {
          const a = mag[k - 1], b = mag[k], c = mag[k + 1], d = .5 * (a - c) / (a - 2 * b + c || 1);
          pk.push(69 + 12 * Math.log2((k + d) * sr / N / 440), b - .25 * (a - c) * d);
        }
        out[f] = pk; if (!(f % 200)) prog(.42 + .4 * f / n * (N > 5000 ? .6 : .4) + (N > 5000 ? 0 : .24));
      }
      return out;
    };
    const cut = 57, hz = m => 440 * Math.pow(2, (m - 69) / 12), low = peaks(8192, Math.round(35 * 8192 / sr), Math.round(hz(cut + 1) * 8192 / sr), 2), high = peaks(4096, Math.round(hz(cut - 1) * 4096 / sr), Math.min(2047, Math.round(2700 * 4096 / sr)), 1);
    let sx = 0, sy = 0; for (const f of high) for (let i = 0; i < f.length; i += 2) { const d = (f[i] - Math.round(f[i])) * 2 * Math.PI, v = Math.sqrt(f[i + 1]); sx += v * Math.cos(d); sy += v * Math.sin(d); }
    return { low, high, tune: Math.atan2(sy, sx) / (2 * Math.PI), H, sv };
  }
  function chromas(sp, times, end) {
    const { low, high, tune, H, sv } = sp, cut = 57, P = HI - LO + 1, res = [], nh = HARM.length, HH = Int32Array.from(HARM, h => h[0]), HG = Float64Array.from(HARM, h => h[1]);
    for (let i = 0; i < times.length; i++) {
      const t = times[i], e = times[i + 1] ?? Math.min(end, t + (t - (times[i - 1] || 0))), a = Math.max(0, Math.round((t + .035) * sv / H)), z = Math.max(a + 1, Math.round((e + .01) * sv / H)), y = new Float32Array(P); let cnt = 0;
      for (let f = a; f < z && f < high.length; f++) { cnt++; for (const [set, lo, hi] of [[low[f], LO - 1, cut + .5], [high[f], cut + .5, HI + 1]]) for (let q = 0; q < set.length; q += 2) { const m = set[q] - tune; if (m < lo || m >= hi) continue; const r = Math.round(m); if (r >= LO && r <= HI) y[r - LO] += set[q + 1] * Math.max(0, 1 - 1.2 * Math.abs(m - r)); } }
      let en = 0; for (let k = 0; k < P; k++) { y[k] /= cnt || 1; en += y[k] * y[k]; }
      en = Math.sqrt(en);
      // blanchiment local puis notes les plus probables
      const yw = new Float32Array(P); for (let k = 0; k < P; k++) { let m = 0, c = 0; for (let j = Math.max(0, k - 9); j <= Math.min(P - 1, k + 9); j++) { m += y[j] * y[j]; c++; } yw[k] = y[k] / Math.pow(Math.sqrt(m / c) + 1e-3 * en + 1e-9, .5); }
      const q = new Float32Array(P).fill(1), rec = new Float32Array(P), num = new Float32Array(P);
      for (let k = 0; k < P; k++) for (let j = 0; j < nh && k + HH[j] < P; j++) num[k] += HG[j] * yw[k + HH[j]];
      for (let it = 0; it < 24; it++) { rec.fill(0); for (let k = 0; k < P; k++) if (q[k] > 1e-6) for (let j = 0; j < nh && k + HH[j] < P; j++) rec[k + HH[j]] += HG[j] * q[k]; for (let k = 0; k < P; k++) { let d = 1e-6; for (let j = 0; j < nh && k + HH[j] < P; j++) d += HG[j] * rec[k + HH[j]]; q[k] *= num[k] / d; } }
      const hi = new Float32Array(12), lo = new Float32Array(12);
      for (let k = 0; k < P; k++) { const m = k + LO, v = q[k]; if (m >= 50) hi[m % 12] += v * (m > 86 ? .3 : m > 79 ? .6 : 1); else hi[m % 12] += v * .3; if (m <= 52) lo[m % 12] += v * (m < 45 ? 1 : .55); }
      res.push({ hi, lo, en });
    }
    const nrm = v => { let s = 0; for (const q of v) s += q * q; s = Math.sqrt(s) || 1; return v.map(q => q / s); };
    return res.map(c => ({ hi: nrm(c.hi.map(Math.sqrt)), lo: nrm(c.lo), en: c.en }));
  }

  // Reconnaissance apprise (eval/apprendre/accords.py) : le même petit réseau lit les notes vues depuis chacune des 12 fondamentales.
  // Entrée : 24 valeurs (notes, graves) de l'instant, d'avant et d'après. Sortie : logarithme de probabilité de 12 × 7 accords.
  const NH = 48, NET = (() => { const t = atob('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'), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return Float32Array.from(new Int16Array(u.buffer), v => v / 2000); })();
  const TYPES = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'dim'];
  function listen(ch) {
    const n = ch.length, avg = (i, j) => { const a = new Float32Array(24); for (const k of [i, j]) if (ch[k]) for (let p = 0; p < 12; p++) { a[p] += ch[k].hi[p] / 2; a[12 + p] += ch[k].lo[p] / 2; } return a; }, W = 0, BA = 72 * NH, W2 = BA + NH, B2 = W2 + 7 * NH, h = new Float32Array(NH), x = new Float32Array(72);
    return ch.map((c, i) => {
      const cur = new Float32Array(24); for (let p = 0; p < 12; p++) { cur[p] = c.hi[p]; cur[12 + p] = c.lo[p]; }
      const F = [cur, avg(i - 2, i - 1), avg(i + 1, i + 2)], o = new Float32Array(84); let mx = -1e9;
      for (let r = 0; r < 12; r++) {
        for (let g = 0; g < 3; g++) for (let b = 0; b < 2; b++) for (let k = 0; k < 12; k++) x[24 * g + 12 * b + k] = F[g][12 * b + (r + k) % 12];
        for (let j = 0; j < NH; j++) { let v = NET[BA + j]; for (let k = 0, w = W + 72 * j; k < 72; k++) v += NET[w + k] * x[k]; h[j] = v > 0 ? v : 0; }
        for (let q = 0; q < 7; q++) { let v = NET[B2 + q]; for (let j = 0; j < NH; j++) v += NET[W2 + q * NH + j] * h[j]; o[7 * r + q] = v; if (v > mx) mx = v; }
      }
      let z = 0; for (const v of o) z += Math.exp(v - mx); z = mx + Math.log(z); for (let k = 0; k < 84; k++) o[k] -= z; return o;
    });
  }

  /* Suite d'accords la plus plausible, une case par demi-temps. Changer coûte moins cher au début d'une mesure. */
  const PEN = [1.5, 2, 3], IV = .9;
  function decode(lp, ch, meter, phase, cmp) {
    const M = 2 * meter, n = ch.length, S = 84, med = ch.map(c => c.en).sort((a, b) => a - b)[n >> 1] || 1, quiet = ch.map(c => c.en < .05 * med), back = []; let score = new Float64Array(S);
    for (let i = 0; i < n; i++) {
      const pos = ((i - 2 * phase) % M + M) % M, pen = pos === 0 ? PEN[0] : cmp ? (pos % 6 === 0 ? PEN[1] : pos % 2 ? 99 : 4) : pos % 2 ? PEN[2] : PEN[1], nx = new Float64Array(S), bk = new Uint8Array(S); let bi = 0; for (let s = 1; s < S; s++) if (score[s] > score[bi]) bi = s;
      for (let s = 0; s < S; s++) { const mv = score[bi] - pen, stay = score[s] >= mv; bk[s] = stay ? s : bi; nx[s] = (stay ? score[s] : mv) + (quiet[i] ? 0 : lp[i][s]); }
      score = nx; back.push(bk);
    }
    let s = 0; for (let k = 1; k < S; k++) if (score[k] > score[s]) s = k;
    const path = new Array(n); for (let i = n - 1; i >= 0; i--) { path[i] = s; s = back[i][s]; }
    const out = new Array(n).fill(null), conf = new Array(n).fill(0), alt = [];
    for (let i = 0; i < n;) {
      let j = i; while (j < n && path[j] === path[i]) j++;
      const r = path[i] / 7 | 0, q = TYPES[path[i] % 7], lo = new Float32Array(12), A = new Float32Array(84), rt = new Float32Array(12); let w = 0, k = 0;
      for (let t = i; t < j; t++) { if (quiet[t]) continue; k++; for (let c = 0; c < 84; c++) A[c] += lp[t][c]; for (let c = 0; c < 12; c++) { let e = 0; for (let u = 0; u < 7; u++) e += Math.exp(lp[t][7 * c + u]); rt[c] += Math.log(e + 1e-9); } }
      for (let t = i; t < Math.min(j, i + M); t++) { const g = t === i || (t - i) % 4 === 0 ? 2 : 1; w += g; ch[t].lo.forEach((v, p) => lo[p] += g * v); }
      let b = 0; lo.forEach((v, p) => { if (v > lo[b]) b = p; });
      const iv = (b - r + 12) % 12, slash = iv && [3, 4, 7].includes(iv) && QUAL[q].includes(iv) && lo[b] > 1.7 * lo[r] + .15 * w;
      for (let t = i; t < j; t++) out[t] = quiet[t] ? null : slash ? { r, q, b } : { r, q };
      if (k) { // confiance étalonnée sur des enregistrements réels (eval/apprendre/accords.py), et deux autres lectures
        let o = -99; for (let c = 0; c < 12; c++) if (c !== r) o = Math.max(o, rt[c] / k);
        conf.fill(Math.round(100 / (1 + Math.exp(1.026 - .697 * Math.min(6, rt[r] / k - o) - .879 * Math.min(8, j - i) / 8))), i, j);
        const best = []; for (const c of Array.from(A.keys()).sort((x, y) => A[y] - A[x])) { const cr = c / 7 | 0; if (c === path[i] || best.some(x => x[0] === cr)) continue; best.push([cr, TYPES[c % 7]]); if (best.length === 2) break; } alt.push([i, ...best.map(x => x.join('.'))]);
      }
      i = j;
    }
    return { slots: out, conf, alt };
  }

  /* Tons au fil du morceau. Chaque accord rend certains tons plus plausibles (KT : table comptée sur des partitions et grilles annotées) ; changer de ton coûte cher et se fait au début d'une mesure. */
  const KT = [[[2.91, -0.23, -0.6, -2.07], [-2.66, -2.66, -2.66, -1.55], [-0.58, 0.11, 0.86, -0.91], [-1.95, -2.07, -2.66, -2.66], [-1.04, -1.03, 0.42, -2.66], [1.53, -2.04, -0.8, -2.66], [-2.66, -2.66, -2.66, -2.08], [1.67, 1.52, -0.98, -2.66], [-1.23, -2.66, -2.66, -1.45], [-0.61, -1.46, 0.74, -2.02], [-1.41, -2.66, -1.9, -2.66], [-1.84, -2.66, -2.66, -1.56]], [[-1.34, -1.89, 2.75, -2.66], [-0.4, -2.66, -1.2, -2.14], [-0.94, -2.4, -1.52, 0.9], [1.28, -2.3, -2.06, -2.66], [-2.66, -2.66, -2.66, -1.99], [-1.57, -1.81, 1.41, -2.07], [-2.66, -2.66, -2.66, -1.7], [0.95, 1.29, 0.76, -2.66], [1.49, -0.91, -2.66, -2.66], [-2.66, -2.18, -2.66, -2.4], [0.82, 0.57, -2.24, -2.66], [-2.66, -2.66, -2.66, -1.73]]], KW = [.17, 13, 1];
  const kind = q => { const c = QUAL[q]; return c.includes(3) && !c.includes(4) ? (c.includes(6) ? 3 : 2) : c.includes(4) && c.includes(10) ? 1 : 0; };
  function tonalities(slots, meter, phase) {
    const M = 2 * meter, n = slots.length, cuts = [0]; for (let k = 2 * phase || M; k < n; k += M) cuts.push(k); cuts.push(n);
    const B = cuts.length - 1, back = []; let sc = new Float64Array(24);
    for (let b = 0; b < B; b++) {
      const e = new Float64Array(24); for (let k = cuts[b]; k < cuts[b + 1]; k++) { const c = slots[k]; if (!c) continue; const g = kind(c.q), st = k === cuts[b] ? 1.5 : 1; for (let t = 0; t < 24; t++) e[t] += KW[0] * st * KT[t >= 12 ? 1 : 0][(c.r - t % 12 + 12) % 12][g]; }
      if (!b || b === B - 1) { const c = slots[b ? n - 1 - [...slots].reverse().findIndex(Boolean) : slots.findIndex(Boolean)]; if (c) { const g = kind(c.q); if (g < 3) e[c.r + (g === 2 ? 12 : 0)] += 3 * KW[2]; } }
      let bi = 0; for (let t = 1; t < 24; t++) if (sc[t] > sc[bi]) bi = t; const nx = new Float64Array(24), bk = new Uint8Array(24);
      for (let t = 0; t < 24; t++) { const mv = sc[bi] - (b ? KW[1] : 0), st = sc[t] >= mv; bk[t] = st ? t : bi; nx[t] = (st ? sc[t] : mv) + e[t]; } sc = nx; back.push(bk);
    }
    let t = 0; for (let k = 1; k < 24; k++) if (sc[k] > sc[t]) t = k; const P = new Array(B); for (let b = B - 1; b >= 0; b--) { P[b] = t; t = back[b][t]; }
    const keys = []; for (let b = 0; b < B; b++) if (!b || P[b] !== P[b - 1]) keys.push({ k: cuts[b], r: P[b] % 12, m: P[b] >= 12 ? 1 : 0 });
    const len = new Map(); keys.forEach((q, i) => { const id = q.r + 12 * q.m; len.set(id, (len.get(id) || 0) + (keys[i + 1]?.k ?? n) - q.k); }); const top = [...len].sort((a, b) => b[1] - a[1])[0][0];
    return { keys, key: { r: top % 12, m: top >= 12 ? 1 : 0 } };
  }

  // Mesure et premier temps : changements d'accord, durée des accords, graves et attaques. Poids appris par eval/apprendre/mesure.py
  function barClues(lp, slots, beats, o, div) {
    const n = beats.length, P = beats.map((_, i) => { const a = new Float32Array(84); for (const k of [2 * i, 2 * i + 1]) for (let c = 0; c < 84; c++) a[c] += Math.exp(lp[k][c]) / 2; return a; });
    const nov = P.map((a, i) => { if (!i) return 0; let s = 0; for (let c = 0; c < 84; c++) s += Math.sqrt(a[c] * P[i - 1][c]); return 1 - s; }), hit = (A, w) => beats.map(t => { const f = Math.round(t * o.fps); let m = 0; for (let i = f - w; i <= f + w; i++) m = Math.max(m, A[i] || 0); return m; }), lo = hit(o.low, 3), en = hit(o.env, 3);
    const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1) || 1, N = mean(nov), Lm = mean(lo), Em = mean(en), run = new Float32Array(n); let tot = 0, cnt = 0; const on = new Float32Array(n);
    for (let i = 0; i < slots.length;) { let j = i + 1; while (j < slots.length && slots[j]?.r === slots[i]?.r) j++; if (i && slots[i]) { const b = Math.min(n - 1, i + 1 >> 1), w = Math.min(4, (j - i) / 2); run[b] += w; tot += w; on[b]++; cnt++; } i = j; }
    const lag = m => { let s = 0, k = 0; for (let i = m; i < n; i++) { s += (nov[i] - N) * (nov[i - m] - N); k++; } let v = 0; for (const x of nov) v += (x - N) * (x - N); return k && v ? s / k / (v / n) : 0; }, out = [];
    for (const m of div === 3 ? [2, 4] : [3, 4]) for (let p = 0; p < m; p++) { const at = (a, q) => { let s = 0, k = 0; for (let i = q % m; i < n; i += m) { s += a[i]; k++; } return s / (k || 1); }, h = m % 2 ? p : p + m / 2; out.push({ m, p, f: [at(nov, p) / N, at(lo, p) / Lm, at(en, p) / Em, tot ? at(run, p) * n / tot : 1, cnt ? at(on, p) * n / cnt : 1, m === 4 ? at(nov, h) / N : 0, m === 4 ? at(lo, h) / Lm : 0, m === 4 ? at(lo, p + 1) / Lm + at(lo, p + 3) / Lm : 0, p === 0 ? 1 : 0, lag(m)] }); }
    return out;
  }
  const BW = {"3": [0.57, 0.311, 0.146, 0.764, 0.613, 0.022, -0.002, -0.096, 0.274, 0.291, 0.032], "4": [0.729, 0.4, 0.159, 0.896, 0.745, 0.03, -0.067, -0.265, 0.806, 0.264, -0.032], "c2": [0.292, 0.297, 0.111, 0.467, 0.291, 0.022, -0.002, -0.096, 0.601, 0.035, 1.612], "c4": [0.716, 0.317, 0.305, 0.73, 0.724, 0.099, 0.057, -0.311, 0.926, 0.054, -1.612]};
  function measure(lp, slots, beats, o, div) { let b = null; for (const c of barClues(lp, slots, beats, o, div)) { const w = BW[(div === 3 ? 'c' : '') + c.m]; let s = w[10]; c.f.forEach((v, i) => s += v * w[i]); if (!b || s > b.s) b = { s, meter: c.m, phase: c.p }; } return b; }

  // Autres tempos plausibles, avec leur part de vraisemblance : l'écran peut proposer un doute au lieu d'affirmer
  function tempos(G) { const o = []; for (const c of G.L) { const e = o.find(q => Math.abs(q[0] / c.b - 1) < .03 && q[1] === c.div); if (e) e[2] += c.p; else o.push([c.b, c.div, c.p]); } return o.sort((a, b) => b[2] - a[2]).slice(0, 3).filter((q, i) => !i || q[2] > .03).map(q => [Math.round(q[0]), q[1], Math.round(q[2] * 100)]); }

  function analyze(x, sr, v = 1, prog = () => {}) { // v : vitesse à laquelle le son a été écouté
    let voulu = null; if (typeof v === 'function') { prog = v; v = 1; } else if (v && typeof v === 'object') { voulu = v; v = v.v || 1; } // {bpm, div} : tempo donné par le musicien
    let pk = 0; for (let i = 0; i < x.length; i += 7) pk = Math.max(pk, Math.abs(x[i]));
    if (!(pk > 1e-4)) throw new Error('silence');
    if (pk < .5 || pk > 1) { const y = new Float32Array(x.length); for (let i = 0; i < y.length; i++) y[i] = x[i] * .9 / pk; x = y; }
    const dur = x.length / sr * v, o = onsets(x, sr, prog, v), sp = spectrum(x, sr, prog, v), G = grid(o, sp, voulu); let beats = G.L[0].beats;
    { const cur = drift(o.env, o.fps, G.L[0].b); if (cur) { const on = b => b.reduce((s, t) => { const f = Math.round(t * o.fps); return s + Math.max(o.env[f - 1] || 0, o.env[f] || 0, o.env[f + 1] || 0); }, 0) / b.length, a = track(o.env, o.fps, G.L[0].b); let b = track(o.env, o.fps, G.L[0].b, cur); if (b.length > 5 && on(b) > 1.12 * on(a)) { if (Math.abs(beats[1] - a[1]) > .04 && Math.abs(beats[1] - a[2]) > .04) b = b.slice(1).map((t, i) => (t + b[i]) / 2); beats = b; } } }
    if (beats.length < 4) throw new Error('court');
    const div = G.L[0].div, half = b => b.flatMap((t, i) => [t, (t + (b[i + 1] ?? 2 * t - b[i - 1])) / 2]); prog(.86);
    let raw = chromas(sp, half(beats), dur), lp = listen(raw), d = decode(lp, raw, 4, 0), { meter, phase } = measure(lp, d.slots, beats, o, div);
    if (div === 3) { // mesure composée (6/8, 12/8) : la grille passe à la croche, trois par temps
      const c = beats.flatMap((t, i) => { const e = beats[i + 1] ?? 2 * t - beats[i - 1]; return [t, t + (e - t) / 3, t + 2 * (e - t) / 3]; }), one = chromas(sp, c, dur), l1 = listen(one);
      beats = c; raw = one.flatMap(v => [v, v]); lp = l1.flatMap(v => [v.map(q => q / 2), v.map(q => q / 2)]); meter *= 3; phase *= 3;
    }
    d = decode(lp, raw, meter, phase, div === 3); const { keys, key } = tonalities(d.slots, meter, phase);
    prog(1);
    return { beats: beats.map(b => +b.toFixed(3)), slots: d.slots, meter, phase, key, keys, ...(div === 3 ? { cmp: 1 } : {}), conf: d.conf, alt: d.alt, tempos: tempos(G, beats, div), acd: Math.round(100 * sp.tune) }; // acd : écart de l’enregistrement avec le La 440, en cents
  }

  // Transposition sans changer la durée : étirement WSOLA puis relecture plus ou moins rapide
  function pitchShift(chs, sr, semis, prog = () => {}) {
    const p = Math.pow(2, semis / 12), len = chs[0].length, N = sr > 32000 ? 4096 : 2048, H = N / 2, R = N / 4, w = hann(N), outLen = Math.ceil(len * p) + N;
    const mono = new Float32Array(len); for (const c of chs) for (let i = 0; i < len; i++) mono[i] += c[i];
    const st = chs.map(() => new Float32Array(outLen)); let prev = 0; const total = Math.floor((outLen - N) / H);
    for (let f = 0; f < total; f++) {
      const ideal = Math.round(f * H / p); let pos = ideal;
      if (f) {
        const target = prev + H; let best = -Infinity;
        const test = (o, step) => { let s = 0, e = 1e-6; for (let i = 0; i < H; i += step) { const a = mono[o + i] || 0; s += a * (mono[target + i] || 0); e += a * a; } return s / Math.sqrt(e); };
        for (let d = -R; d <= R; d += 8) { const v = test(ideal + d, 8); if (v > best) { best = v; pos = ideal + d; } }
        const c = pos; best = -Infinity; for (let d = -7; d <= 7; d++) { const v = test(c + d, 4); if (v > best) { best = v; pos = c + d; } }
      }
      for (let k = 0; k < chs.length; k++) { const a = chs[k], b = st[k], o = f * H; for (let i = 0; i < N; i++) b[o + i] += (a[pos + i] || 0) * w[i]; }
      prev = pos; if (!(f % 200)) prog(f / total);
    }
    return st.map(s => { const o = new Float32Array(len); for (let i = 0; i < len; i++) { const q = i * p, j = Math.floor(q), f = q - j; o[i] = (s[j] || 0) * (1 - f) + (s[j + 1] || 0) * f; } return o; });
  }

  // Accompagnement synthétique à partir d'une grille (exemple, ou projet reçu sans audio)
  function synth(song, sr = 44100) {
    const { beats, slots, meter, phase } = song, chords = beats.map((_, i) => slots[2 * i]), n = beats.length, end = beats[n - 1] + (beats[n - 1] - beats[n - 2]) + 1.2, out = new Float32Array(Math.ceil(end * sr));
    const note = (t, m, d, g, harm, dec) => { const f = 440 * Math.pow(2, (m - 69) / 12), s = Math.floor(t * sr), L = Math.floor((d + .08) * sr);
      for (let i = 0; i < L && s + i < out.length; i++) { const u = i / sr, a = Math.min(1, u / .006) * Math.exp(-u * dec) * Math.min(1, Math.max(0, (d + .08 - u) / .08)); let v = 0; for (let h = 0; h < harm.length; h++) v += harm[h] * Math.sin(2 * Math.PI * f * (h + 1) * u) * Math.exp(-u * h * 2); out[s + i] += g * a * v; } };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
    const noise = (t, d, g, hp) => { let l = 0; const s = Math.floor(t * sr); for (let i = 0; i < d * sr * 4 && s + i < out.length; i++) { const v = rnd(), y = hp ? v - l : v; l = v; out[s + i] += g * y * Math.exp(-i / (d * sr)); } };
    for (let i = 0; i < n; i++) {
      const t = beats[i], c = chords[i], len = (beats[i + 1] || t + (t - beats[i - 1])) - t, pos = ((i - phase) % meter + meter) % meter, last = i ? chords[i - 1] : null, same = c && last && c.r === last.r && c.q === last.q && c.b === last.b;
      noise(t, .018, .05, true); noise(t + len / 2, .012, .03, true);
      if (pos === 0 || pos === 2 && meter === 4) { const s = Math.floor(t * sr); for (let k = 0; k < .16 * sr && s + k < out.length; k++) { const u = k / sr; out[s + k] += .32 * Math.sin(2 * Math.PI * (48 * u + 5 * (1 - Math.exp(-u * 40)))) * Math.exp(-u * 22); } }
      else noise(t, .035, .07, false);
      if (!c) continue;
      const bass = c.b ?? c.r, bm = 28 + ((bass - 4 + 12) % 12);
      if (!same || pos % 2 === 0) note(t, bm, len * 1.7, .24, [1, .5, .25, .1], 1.6); else note(t + len / 2, bm, len * .45, .15, [1, .5, .25], 2);
      const h = slots[2 * i + 1], sub = h && !(c.r === h.r && c.q === h.q && c.b === h.b);
      if (sub) { note(t + len / 2, 28 + (((h.b ?? h.r) - 4 + 12) % 12), len * .5, .24, [1, .5, .25, .1], 1.6); for (const iv of QUAL[h.q]) { let m = h.r + iv + 48; while (m < 55) m += 12; while (m > 66) m -= 12; note(t + len / 2, m, len * .5, .085, [1, .35, .12, .08], .9); } }
      if (!same || pos === 0) { let k = i + 1; if (sub) k = -1; while (k > 0 && k < n && chords[k] && chords[k].r === c.r && chords[k].q === c.q && chords[k].b === c.b && ((k - phase) % meter + meter) % meter) k++;
        const d = k < 0 ? len / 2 : (beats[k] || end) - t; for (const iv of QUAL[c.q]) { let m = c.r + iv + 48; while (m < 55) m += 12; while (m > 66) m -= 12; note(t, m, d, .085, [1, .35, .12, .08], .9); } }
    }
    let pk = 0; for (const v of out) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < out.length; i++) out[i] *= .85 / pk;
    return out;
  }

  return { onsets, spectrum, grid, chromas, listen, decode, barClues, tonalities, KW, PEN, QUAL, analyze, pitchShift, synth };
}
if (typeof module !== 'undefined') module.exports = GrilleDSP;
