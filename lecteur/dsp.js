// Moteur audio de Grille : analyse (tempo, temps, accords, tonalité), transposition, synthèse.
// Tout tient dans une fonction pour pouvoir tourner dans la page, dans un worker ou dans Node.
function GrilleDSP() {
  const QUAL = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus4: [0, 5, 7], dim: [0, 3, 6],
    sus2: [0, 2, 7], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 2, 4, 7], '9': [0, 2, 4, 7, 10], m9: [0, 2, 3, 7, 10], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], aug: [0, 4, 8] };
  const DETECT = [['', 0], ['m', 0], ['7', .035], ['maj7', .035], ['m7', .025], ['sus4', .05], ['dim', .06]];

  function makeFFT(n) {
    const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n), bits = Math.log2(n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
    return (re, im) => {
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size *= 2) {
        const half = size / 2, step = n / size;
        for (let i = 0; i < n; i += size) for (let k = 0, w = 0; k < half; k++, w += step) {
          const a = i + k, b = a + half, tr = re[b] * cos[w] + im[b] * sin[w], ti = im[b] * cos[w] - re[b] * sin[w];
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    };
  }
  const hann = n => Float32Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / n));

  // Force des attaques, image par image (toutes bandes, et graves à part)
  function onsets(x, sr, prog, v = 1) { // v : vitesse de l'écoute (2 = son joué deux fois plus vite, même hauteur)
    const N = 1024, H = 256 / v, fft = makeFFT(N), w = hann(N), n = Math.max(1, Math.floor(x.length / H));
    const nb = 28, edge = Array.from({ length: nb + 1 }, (_, i) => Math.max(1, Math.round(40 * Math.pow(9000 / 40, i / nb) / sr * N)));
    for (let i = 1; i <= nb; i++) edge[i] = Math.max(edge[i], edge[i - 1] + 1);
    const env = new Float32Array(n), low = new Float32Array(n), re = new Float32Array(N), im = new Float32Array(N);
    let prev = new Float32Array(nb), cur = new Float32Array(nb);
    for (let f = 0; f < n; f++) {
      const s = Math.round(f * H) - N / 2;
      for (let i = 0; i < N; i++) { re[i] = (x[s + i] || 0) * w[i]; im[i] = 0; }
      fft(re, im);
      let sum = 0;
      for (let b = 0; b < nb; b++) {
        let e = 0; const hi = Math.min(edge[b + 1], N / 2);
        for (let k = edge[b]; k < hi; k++) e += re[k] * re[k] + im[k] * im[k];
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

  function tempo(env, fps) {
    const n = env.length, max = Math.min(n - 1, Math.ceil(fps * 60 / 40) * 4), ac = new Float32Array(max + 2);
    for (let l = 1; l <= max; l++) { let s = 0; for (let i = l; i < n; i++) s += env[i] * env[i - l]; ac[l] = s / (n - l); }
    const at = l => { const i = Math.floor(l), f = l - i; return i + 1 <= max ? ac[i] * (1 - f) + ac[i + 1] * f : 0; };
    let best = 0, bpm = 100;
    for (let b = 45; b <= 210; b += .25) {
      const l = fps * 60 / b, prior = Math.exp(-.5 * Math.pow(Math.log2(b / 100) / .75, 2));
// le demi-temps doit tomber sur une attaque ou un creux, pas entre deux (écarte les tempos aux 2/3)
      const v = (at(l) + .6 * at(2 * l) + .4 * at(4 * l) + .2 * at(3 * l) - .45 * (at(2 * l / 3) + at(4 * l / 3))) * prior;
      if (v > best) { best = v; bpm = b; }
    }
    return bpm;
  }

  function track(env, fps, bpm) {
    const P = fps * 60 / bpm, n = env.length, sc = new Float32Array(n), from = new Int32Array(n).fill(-1), A = 90;
    const lo = Math.round(P * .6), hi = Math.round(P * 1.6), pen = new Float32Array(hi + 1);
    for (let d = lo; d <= hi; d++) pen[d] = -A * Math.pow(Math.log(d / P), 2);
    for (let t = 0; t < n; t++) {
      let b = 0, bi = -1;
      for (let d = lo; d <= hi && d <= t; d++) { const v = sc[t - d] + pen[d]; if (v > b) { b = v; bi = t - d; } }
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

  // Chant lent compté deux fois trop vite : un temps sur deux n'a ni grave ni attaque nette
  function halve(beats, o) {
    const n = beats.length; if (n < 16 || 60 * (n - 1) / (beats[n - 1] - beats[0]) < 98) return beats;
    const e = [0, 0], l = [0, 0]; beats.forEach((t, i) => { const f = Math.round(t * o.fps); let a = 0, b = 0; for (let k = f - 3; k <= f + 3; k++) { a = Math.max(a, o.env[k] || 0); b = Math.max(b, o.low[k] || 0); } e[i % 2] += a; l[i % 2] += b; });
    const pe = Math.min(...e) / (Math.max(...e) || 1), pl = Math.min(...l) / (Math.max(...l) || 1), keep = e[0] >= e[1] ? 0 : 1;
    return pl < HL && pe < .8 || pe < HE ? beats.filter((_, i) => i % 2 === keep) : beats;
  }
  const HL = .4, HE = .58;

  // Spectre par demi-ton de chaque demi-temps, puis séparation notes / harmoniques (moindres carrés positifs)
  const LO = 28, HI = 100, HARM = [[0, 1], [12, .62], [19, .45], [24, .33], [28, .25], [31, .18], [34, .13], [36, .1]];
  function chromas(x, sr, times, end, prog, v = 1) {
    const H = 1024 / v, sv = sr / v, peaks = (N, k0, k1, every) => {
      const fft = makeFFT(N), w = hann(N), n = Math.ceil(x.length / H), re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2), out = new Array(n);
      for (let f = 0; f < n; f++) {
        if (f % every) { out[f] = out[f - 1]; continue; }
        const s = Math.round(f * H) - N / 2;
        for (let i = 0; i < N; i++) { re[i] = (x[s + i] || 0) * w[i]; im[i] = 0; }
        fft(re, im);
        for (let k = k0 - 1; k <= k1; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * 2 / N;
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
    const tune = Math.atan2(sy, sx) / (2 * Math.PI), P = HI - LO + 1, res = [];
    for (let i = 0; i < times.length; i++) {
      const t = times[i], e = times[i + 1] ?? Math.min(end, t + (t - (times[i - 1] || 0))), a = Math.max(0, Math.round((t + .035) * sv / H)), z = Math.max(a + 1, Math.round((e + .01) * sv / H)), y = new Float32Array(P); let cnt = 0;
      for (let f = a; f < z && f < high.length; f++) { cnt++; for (const [set, lo, hi] of [[low[f], LO - 1, cut + .5], [high[f], cut + .5, HI + 1]]) for (let q = 0; q < set.length; q += 2) { const m = set[q] - tune; if (m < lo || m >= hi) continue; const r = Math.round(m); if (r >= LO && r <= HI) y[r - LO] += set[q + 1] * Math.max(0, 1 - 1.2 * Math.abs(m - r)); } }
      let en = 0; for (let k = 0; k < P; k++) { y[k] /= cnt || 1; en += y[k] * y[k]; }
      en = Math.sqrt(en);
      // blanchiment local puis notes les plus probables
      const yw = new Float32Array(P); for (let k = 0; k < P; k++) { let m = 0, c = 0; for (let j = Math.max(0, k - 9); j <= Math.min(P - 1, k + 9); j++) { m += y[j] * y[j]; c++; } yw[k] = y[k] / Math.pow(Math.sqrt(m / c) + 1e-3 * en + 1e-9, .5); }
      const q = new Float32Array(P).fill(1), rec = new Float32Array(P), num = new Float32Array(P);
      for (let k = 0; k < P; k++) for (const [h, g] of HARM) if (k + h < P) num[k] += g * yw[k + h];
      for (let it = 0; it < 24; it++) { rec.fill(0); for (let k = 0; k < P; k++) if (q[k] > 1e-6) for (const [h, g] of HARM) if (k + h < P) rec[k + h] += g * q[k]; for (let k = 0; k < P; k++) { let d = 1e-6; for (const [h, g] of HARM) if (k + h < P) d += g * rec[k + h]; q[k] *= num[k] / d; } }
      const hi = new Float32Array(12), lo = new Float32Array(12);
      for (let k = 0; k < P; k++) { const m = k + LO, v = q[k]; if (m >= 50) hi[m % 12] += v * (m > 86 ? .3 : m > 79 ? .6 : 1); else hi[m % 12] += v * .3; if (m <= 52) lo[m % 12] += v * (m < 45 ? 1 : .55); }
      res.push({ hi, lo, en });
    }
    const nrm = v => { let s = 0; for (const q of v) s += q * q; s = Math.sqrt(s) || 1; return v.map(q => q / s); };
    return res.map(c => ({ hi: nrm(c.hi.map(Math.sqrt)), lo: nrm(c.lo), en: c.en }));
  }

  // Un refrain revient : moyenne les passages qui se ressemblent sur deux mesures, à la même place dans la mesure
  function repeat(ch, meter, phase) {
    const M = 2 * meter, n = ch.length, bars = [], W = 2; for (let k = (2 * phase) % M; k + M <= n; k += M) bars.push(k); if (bars.length < 6) return ch;
    const sim = (a, b) => { let s = 0; for (let k = 0; k < M; k++) for (let p = 0; p < 12; p++) s += ch[a + k].hi[p] * ch[b + k].hi[p] * .7 + ch[a + k].lo[p] * ch[b + k].lo[p] * .3; return s / M; };
    const B = bars.length, S = Array.from({ length: B }, () => new Float32Array(B)); for (let i = 0; i < B; i++) for (let j = i; j < B; j++) S[i][j] = S[j][i] = sim(bars[i], bars[j]);
    const out = ch.slice();
    for (let i = 0; i < B; i++) {
      const c = []; for (let j = 0; j < B; j++) { if (j === i) continue; let s = S[i][j], w = 1; for (let d = -1; d < W; d++) if (d && i + d >= 0 && j + d >= 0 && i + d < B && j + d < B) { s += .5 * S[i + d][j + d]; w += .5; } c.push([s / w, S[i][j], j]); }
      c.sort((a, b) => b[0] - a[0]); const near = c.filter(q => q[0] > RS && q[1] > RS).slice(0, 5); if (!near.length) continue;
      for (let k = 0; k < M; k++) { const hi = ch[bars[i] + k].hi.slice(), lo = ch[bars[i] + k].lo.slice(); for (const [s, , j] of near) { const g = RG * (s - RS) / (1 - RS); const q = ch[bars[j] + k]; for (let p = 0; p < 12; p++) { hi[p] += g * q.hi[p]; lo[p] += g * q.lo[p]; } }
        const nm = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map(x => x / s); }; out[bars[i] + k] = { hi: nm(hi), lo: nm(lo), en: ch[bars[i] + k].en }; }
    }
    return out;
  }
  const RS = .65, RG = 1;

  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(a, b, r) { let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += a[i] / 12; mb += b[i] / 12; } let s = 0, u = 0, v = 0; for (let i = 0; i < 12; i++) { const p = a[(i + r) % 12] - ma, q = b[i] - mb; s += p * q; u += p * p; v += q * q; } return s / Math.sqrt(u * v || 1); }
  // Tonalité : profil des notes, puis rôle des accords (tonique, cadence, dominante 7)
  const FIT = [{ 0: ['M', .95], 2: ['m', .6], 4: ['m', .45], 5: ['M', .8], 7: ['M', .85], 9: ['m', .65] }, { 0: ['m', 1], 3: ['M', .6], 5: ['m', .75], 7: ['*', .75], 8: ['M', .65], 10: ['M', .6], 2: ['d', .5] }];
  const kind = q => { const c = QUAL[q]; return c.includes(3) && !c.includes(4) ? (c.includes(6) ? 'd' : 'm') : 'M'; };
  function findKey(ch, chords, meter, phase) {
    const sum = new Float32Array(12); ch.forEach(c => c.hi.forEach((v, i) => sum[i] += v * v + .4 * c.lo[i]));
    let best = -9, key = { r: 0, m: 0 }; const n = chords ? chords.length : 0;
    for (let r = 0; r < 12; r++) for (const m of [0, 1]) {
      let v = corr(sum, m ? MIN : MAJ, r);
      if (chords) {
        let s = 0; chords.forEach((c, i) => {
          if (!c) return; const d = (c.r - r + 12) % 12, f = FIT[m][d], k = kind(c.q), pos = ((i - 2 * phase) % (2 * meter) + 2 * meter) % (2 * meter), w = 1 + (pos === 0 ? .3 : 0);
          if (f && (f[0] === '*' || f[0] === k)) s += f[1] * w; else s -= .6 * w;
          if (c.q === '7') s += d === 7 ? .35 : d === 0 ? -.3 : 0; if (c.q === 'maj7' && d === 7) s -= .3;
        });
        const ends = [...chords.slice(0, 4 * meter), ...chords.slice(-4 * meter)].filter(Boolean), t = ends.filter(c => c.r === r && kind(c.q) === (m ? 'm' : 'M')).length / (ends.length || 1);
        v = .5 * v + 1.2 * s / n + .35 * t;
      }
      if (v > best) { best = v; key = { r, m }; }
    }
    return key;
  }

  const IV = .9, DW = .8; // poids de la tierce à la basse, et des accords longs pour le premier temps
  function decode(ch, key, meter, phase) { // une case par demi-temps
    const M = 2 * meter, scale = (key.m ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(i => (i + key.r) % 12), st = [];
    for (let r = 0; r < 12; r++) for (const [q, p] of DETECT) {
      const t = new Float32Array(12); QUAL[q].forEach((k, i) => t[(r + k) % 12] = [1, 1, .9, .75][i]);
      let s = 0; for (const v of t) s += v * v; s = Math.sqrt(s);
      const out = QUAL[q].filter(k => !scale.includes((r + k) % 12) && !(key.m && (r + k) % 12 === (key.r + 11) % 12)).length;
      st.push({ r, q, maj: q === '' || q === '7', t: t.map(v => v / s), bias: -p - .03 * out });
    }
    const n = ch.length, S = st.length, med = ch.map(c => c.en).sort((a, b) => a - b)[n >> 1] || 1, quiet = ch.map(c => c.en < .05 * med);
    let score = new Float64Array(S); const back = [];
    for (let i = 0; i < n; i++) {
      const c = ch[i], pos = ((i - 2 * phase) % M + M) % M, pen = pos === 0 ? .08 : pos === meter && !(meter % 2) ? .13 : pos % 2 === 0 ? .18 : .27;
      let bi = 0; for (let s = 1; s < S; s++) if (score[s] > score[bi]) bi = s;
      const nx = new Float64Array(S), bk = new Uint8Array(S), bw = pos % 4 === 0 ? .3 : .15; // la basse compte surtout sur les temps forts
      for (let s = 0; s < S; s++) {
        const move = score[bi] - pen, stay = score[s] >= move; bk[s] = stay ? s : bi; let e = 0;
        if (!quiet[i]) { const T = st[s].t; for (let k = 0; k < 12; k++) e += c.hi[k] * T[k]; e += bw * Math.max(c.lo[st[s].r], IV * (st[s].maj ? c.lo[(st[s].r + 4) % 12] : 0)) + .04 * c.lo[(st[s].r + 7) % 12] + st[s].bias; }
        nx[s] = (stay ? score[s] : move) + e * .5;
      }
      score = nx; back.push(bk);
    }
    let s = 0; for (let k = 1; k < S; k++) if (score[k] > score[s]) s = k;
    const path = new Array(n); for (let i = n - 1; i >= 0; i--) { path[i] = s; s = back[i][s]; }
    const out = new Array(n).fill(null);
    for (let i = 0; i < n;) {
      let j = i; while (j < n && path[j] === path[i]) j++;
      const c = st[path[i]], lo = new Float32Array(12); let w = 0;
      for (let k = i; k < Math.min(j, i + M); k++) { const g = k === i || (k - i) % 4 === 0 ? 2 : 1; w += g; ch[k].lo.forEach((v, p) => lo[p] += g * v); }
      let b = 0; lo.forEach((v, p) => { if (v > lo[b]) b = p; });
      const iv = (b - c.r + 12) % 12, slash = iv && [3, 4, 7].includes(iv) && QUAL[c.q].includes(iv) && lo[b] > 1.7 * lo[c.r] + .15 * w;
      const rel = slash && iv === 3; // 6m sur 1 à la basse : c'est l'accord de 1
      for (let k = i; k < j; k++) out[k] = quiet[k] ? null : rel ? { r: b, q: '' } : slash ? { r: c.r, q: c.q, b } : { r: c.r, q: c.q };
      i = j;
    }
    return out;
  }

  function downbeat(ch, beats, low, fps, prev, sl) { // ch : une case par demi-temps
    const n = beats.length, m2 = (a, b) => a.map((v, i) => v + b[i]), B = beats.map((_, i) => ({ hi: m2(ch[2 * i].hi, ch[2 * i + 1].hi), lo: m2(ch[2 * i].lo, ch[2 * i + 1].lo) }));
    const cos = (a, b) => { let s = 0, u = 0, v = 0; for (let k = 0; k < 12; k++) { s += a[k] * b[k]; u += a[k] * a[k]; v += b[k] * b[k]; } return s / Math.sqrt(u * v || 1); };
    const nov = B.map((c, i) => { if (i < 1 || i >= n - 1) return 0; const p = B[Math.max(0, i - 2)], q = B[i + 1]; return (1 - cos(m2(p.hi, B[i - 1].hi), m2(c.hi, q.hi))) + .4 * (1 - cos(c.lo, B[i - 1].lo)); });
    const hit = beats.map(t => { const f = Math.round(t * fps); let m = 0; for (let i = f - 3; i <= f + 3; i++) m = Math.max(m, low[i] || 0); return m; });
    const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1), mn = mean(nov) || 1, mh = mean(hit) || 1;
    const rate = m => { let b = { v: -9, p: 0 }; for (let p = 0; p < m; p++) { let s = 0, c = 0; for (let i = p; i < n; i += m) { s += nov[i] / mn + .2 * hit[i] / mh; c++; } s /= c || 1; if (s > b.v) b = { v: s, p }; } return b; };
    const four = rate(4), three = rate(3);
    if (prev && prev.meter === 4) { // les accords longs commencent sur le premier temps
      const c = [0, 0, 0, 0]; let tot = 0; for (let i = 1; i < sl.length;) { let j = i + 1; const a = sl[i], b = sl[i - 1]; if (!a || b && a.r === b.r && a.q[0] === b.q[0]) { i++; continue; } while (j < sl.length && sl[j] && sl[j].r === a.r) j++; const w = Math.min(8, j - i); if (i % 2 === 0) c[i / 2 % 4] += w; tot += w; i = j; }
      const sc = [0, 1, 2, 3].map(p => { let s = 0, k = 0; for (let i = p; i < n; i += 4) { s += nov[i] / mn + .2 * hit[i] / mh; k++; } return s / k + DW * 4 * c[p] / (tot || 1); });
      return { meter: 4, phase: sc.indexOf(Math.max(...sc)) }; }
    return three.v > four.v * 1.12 ? { meter: 3, phase: three.p } : { meter: 4, phase: four.p };
  }

  function analyze(x, sr, v = 1, prog = () => {}) { // v : vitesse à laquelle le son a été écouté
    if (typeof v === 'function') { prog = v; v = 1; }
    let pk = 0; for (let i = 0; i < x.length; i += 7) pk = Math.max(pk, Math.abs(x[i]));
    if (!(pk > 1e-4)) throw new Error('silence');
    if (pk < .5 || pk > 1) { const y = new Float32Array(x.length); for (let i = 0; i < y.length; i++) y[i] = x[i] * .9 / pk; x = y; }
    const dur = x.length / sr * v, o = onsets(x, sr, prog, v), bpm = tempo(o.env, o.fps); let beats = track(o.env, o.fps, bpm);
    if (beats.length < 4) throw new Error('court');
    beats = halve(beats, o);
    const times = beats.flatMap((b, i) => [b, (b + (beats[i + 1] ?? 2 * b - beats[i - 1])) / 2]);
    const raw = chromas(x, sr, times, dur, prog, v); prog(.9);
    let { meter, phase } = downbeat(raw, beats, o.low, o.fps), ch = repeat(raw, meter, phase);
    let key = findKey(ch), slots = decode(ch, key, meter, phase);
    key = findKey(ch, slots, meter, phase); slots = decode(ch, key, meter, phase); 
    const again = downbeat(raw, beats, o.low, o.fps, { meter, phase }, slots); if (meter === 4 && again.phase !== phase) { phase = again.phase; ch = repeat(raw, meter, phase); slots = decode(ch, key, meter, phase); key = findKey(ch, slots, meter, phase); slots = decode(ch, key, meter, phase); }
    prog(1);
    return { beats: beats.map(b => +b.toFixed(3)), slots, meter, phase, key };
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

  return { QUAL, analyze, pitchShift, synth };
}
if (typeof module !== 'undefined') module.exports = GrilleDSP;
