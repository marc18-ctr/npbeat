/* NpBeat, saisie : une grille écrite ou collée devient un titre qu'on peut jouer, transposer et travailler, sans aucun son.
   Compris : noms anglais (C, F#m7, G/B), français (Do, Fa#m7, Sol/Si), degrés (1, 6m, 5/7, 7♭) si le ton est donné ; barres | ; % pour répéter ;
   « x2 » en fin de ligne ; parties entre crochets ou suivies de deux-points. Fonctions sans écran. Tests : node test/unit/saisie.test.js */
const NpSaisie = (() => {
  const mod = (a, n = 12) => ((a % n) + n) % n, EN = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }, FR = { do: 0, ut: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 }, DEG = [0, 2, 4, 5, 7, 9, 11];
  /* Type écrit → type connu du moteur. 'pres' : lu au plus proche, à signaler. */
  const T = { '': '', M: '', maj: '', m: 'm', min: 'm', '-': 'm', mi: 'm', 7: '7', dom7: '7', maj7: 'maj7', M7: 'maj7', ma7: 'maj7', '7M': 'maj7', '△': 'maj7', 'Δ': 'maj7', m7: 'm7', min7: 'm7', '-7': 'm7', mi7: 'm7', sus4: 'sus4', sus: 'sus4', 4: 'sus4', sus2: 'sus2', 2: 'sus2', dim: 'dim', '°': 'dim', o: 'dim', dim7: 'dim7', '°7': 'dim7', o7: 'dim7', m7b5: 'm7b5', 'ø': 'm7b5', 'ø7': 'm7b5', '-7b5': 'm7b5', 6: '6', m6: 'm6', min6: 'm6', add9: 'add9', add2: 'add9', 9: '9', m9: 'm9', aug: 'aug', '+': 'aug', '7+': 'aug' };
  const PRES = [[/^(maj|M|ma)(9|11|13)/, 'maj7'], [/^(m|min|-)(11|13)/, 'm9'], [/^(7sus4?|9sus4?|11)/, 'sus4'], [/^13/, '9'], [/^7(?=[b#(]|alt|$)/, '7'], [/^(69|6\/9)/, '6'], [/^m(in)?(add9|2)/, 'm'], [/^(m|min|-)(?=\d|add|b\d|#|$)/, 'm'], [/^5$/, '']];
  const alt = s => [...s].reduce((n, c) => n + (c === '#' || c === '♯' ? 1 : c === 'b' || c === '♭' ? -1 : 0), 0);
  function type(q) { q = q.replace(/[()\s]/g, '').replace(/♭/g, 'b').replace(/♯/g, '#'); if (Object.hasOwn(T, q)) return { q: T[q] }; for (const [re, v] of PRES) if (re.test(q)) return { q: v, pres: 1 }; return null; }
  /* Fondamentale en tête de texte. ton : { r } nécessaire pour les degrés */
  function note(t, ton) {
    let m = t.match(/^(do|ut|re|ré|mi|fa|sol|la|si)([#b♯♭]*)/i); if (m) return { r: mod(FR[m[1].toLowerCase().replace('é', 'e')] + alt(m[2])), n: m[0].length };
    m = t.match(/^([A-G])([#b♯♭]*)/); if (m) return { r: mod(EN[m[1].toLowerCase()] + alt(m[2])), n: m[0].length };
    m = t.match(/^([#b♯♭]?)([1-7])([#b♯♭]?)/); if (m && ton) return { r: mod(ton.r + DEG[m[2] - 1] + alt(m[1]) + alt(m[3])), n: m[0].length, d: 1 };
    return null;
  }
  function accord(t, ton) {
    if (!t || t.length > 16) return null; const a = note(t, ton); if (!a) return null; let reste = t.slice(a.n), b;
    const s = reste.lastIndexOf('/'); if (s >= 0 && reste.slice(s + 1) !== '9') { const x = note(reste.slice(s + 1), ton); if (!x || x.n !== reste.length - s - 1) return null; b = x.r; reste = reste.slice(0, s); }
    const q = type(reste); if (!q) return null; return { r: a.r, q: q.q, ...(b != null && b !== a.r ? { b } : {}), ...(q.pres ? { pres: 1 } : {}) };
  }
  const PARTIE = /^\s*[\[(]?\s*((?:intro|couplet|verset|refrain|ch(?:œ|oe)ur|chorus|verse|pont|bridge|pré-?refrain|pre-?chorus|prière|vamp|interlude|instru(?:mental)?|solo|tag|final|fin|outro|coda|sebene|montée|partie)[^\])|:]{0,24})\s*[\])]?\s*:?\s*/i;
  /* Texte → { mesures: [[accord…]], parties: { n° de mesure : nom }, non: [mots non compris], pres: [accords lus au plus proche] } */
  function lire(txt, ton) {
    const mesures = [], parties = {}, non = [], pres = new Set(); let der = null;
    for (let l of String(txt).slice(0, 20000).split(/\r?\n/)) {
      l = l.replace(/[‖║]/g, '|').replace(/\|[|:]|:\|/g, '|').trim(); if (!l) continue;
      const p = l.match(PARTIE); if (p && !accord(p[1].trim(), ton)) { parties[mesures.length] ??= p[1].trim().replace(/^./, c => c.toUpperCase()).slice(0, 40); l = l.slice(p[0].length); } if (!l.trim()) continue;
      let fois = 1; const x = l.match(/\s*[(]?(?:[x×*]\s*([2-9]|1[0-6])|([2-9]|1[0-6])\s*[x×*])[)]?\s*$/i); if (x) { fois = +(x[1] || x[2]); l = l.slice(0, x.index); }
      const barres = l.includes('|'), cases = barres ? l.split('|').map(c => c.trim()) : l.split(/[\s,;–—]+|\s-\s/); if (barres) { if (!cases[0]) cases.shift(); if (!cases.at(-1)) cases.pop(); }
      const M = [], rate = [];
      for (const c of cases) { if (/^(%|\.\/\.|𝄎)$/.test(c)) { if (M.at(-1) || mesures.at(-1)) M.push([...(M.at(-1) || mesures.at(-1))]); continue; } const mots = c.split(/[\s,;]+|(?<=\S)\s*-\s+/).filter(Boolean), o = []; for (const t of mots) { if (/^[-–.]$/.test(t)) { o.push(o.at(-1) || der); continue; } const a = accord(t, ton); if (a) { if (a.pres) { pres.add(t); delete a.pres; } o.push(der = a); } else rate.push(t); } const v = o.filter(Boolean); if (v.length) M.push(v); }
      /* Une ligne de paroles n'est pas une ligne d'accords : plus de mots incompris que d'accords, on la laisse de côté */
      const n = M.reduce((s, m) => s + m.length, 0); if (rate.length > n) continue; non.push(...rate); for (let k = 0; k < fois && mesures.length < 400; k++) mesures.push(...M.map(m => [...m]));
    }
    for (const k in parties) if (+k >= mesures.length) delete parties[k]; return { mesures, parties, non: [...new Set(non)].slice(0, 12), pres: [...pres].slice(0, 12) };
  }
  /* Ton le plus probable d'une suite d'accords : notes de la gamme, repos au début et à la fin. C'est une estimation. */
  const GAMME = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]], TIERCE = q => /^(m(?!aj)|dim)/.test(q) ? 1 : 0;
  function ton(M) { const L = M.flat(); if (!L.length) return { r: 0, m: 0 }; let best = { s: -1 }; for (let r = 0; r < 12; r++) for (const m of [0, 1]) { let s = 0; for (const c of L) { const d = GAMME[m].indexOf(mod(c.r - r)); if (d < 0) { s -= .6; continue; } const mineur = (m ? [1, 1, 0, 1, 1, 0, 0] : [0, 1, 1, 0, 0, 1, 1])[d]; s += mineur === TIERCE(c.q) ? 1 : m && d === 4 ? .9 : .3; } const chez = c => c && c.r === r && TIERCE(c.q) === m, cinq = L.some(c => mod(c.r - r) === 7 && TIERCE(c.q) === 0); s += (chez(L[0]) ? 1.2 : 0) + (chez(L.at(-1)) ? 1.5 : 0) + (m ? cinq ? 0 : -1 : .05); if (s > best.s) best = { r, m, s }; } return { r: best.r, m: best.m }; }
  /* Grille lue → titre NpBeat. Les accords viennent du musicien : ils sont marqués vérifiés (102), pas « détectés ». */
  function titre({ mesures, parties }, { nom, bpm = 72, temps = 4, ton: k, id, at = Date.now() }) {
    const h = 60 / bpm, beats = [], slots = [], sections = {}; mesures.forEach((m, i) => { if (parties[i]) sections[beats.length] = parties[i]; for (let j = 0; j < 2 * temps; j++) { if (j % 2 === 0) beats.push(+(.1 + beats.length * h).toFixed(4)); slots.push({ ...m[Math.min(m.length - 1, Math.floor(j * m.length / (2 * temps)))] }); } });
    return { id, at, title: String(nom || 'Grille écrite').slice(0, 80), dur: +(beats.length * h + .6).toFixed(3), beats, slots, meter: temps, phase: 0, key: k || ton(mesures), sections, lyrics: [], pitch: 0, speed: 1, conf: slots.map(() => 102), main: 1 };
  }
  return { accord, lire, ton, titre };
})();
if (typeof module !== 'undefined') module.exports = NpSaisie;
