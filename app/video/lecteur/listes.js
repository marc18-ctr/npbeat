/* NpBeat, listes de chants : programmes (dimanche, répétition) et dossiers de classement, plus la lecture d'un message reçu. Fonctions pures. Tests : node test/listes.test.js
   Une liste : {id, nom, date, info, genre, items:[…], u}. genre : '' pour un programme, 'dossier' pour un classement. info : le reste du message (pensée du culte, tenue).
   Une ligne : {n, id, v, t, ton, note, rub, deb}. n : numéro unique ; id : titre NpBeat, 'yt-…' même si la vidéo n'a pas encore été écoutée, '' pour un moment sans chant ; v : vidéo YouTube ; t : nom affiché ;
   ton : décalage en demi-tons ou null (ton du titre) ; rub : moment du culte (Louange, Offrandes…) ; deb : seconde où le chant commence dans la vidéo, 0 si c'est le début. */
const NpListe = (() => {
  const txt = (v, n) => String(v ?? '').slice(0, n), num = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6), okId = i => /^(s\d{10,16}|yt-[\w-]{11})$/.test(i);
  const ligne = i => ({ n: txt(i.n, 20) || num(), id: okId(i.id) ? i.id : '', v: /^[\w-]{11}$/.test(i.v) ? i.v : /^yt-/.test(i.id) && okId(i.id) ? i.id.slice(3) : '', t: txt(i.t, 80), ton: Number.isInteger(i.ton) && Math.abs(i.ton) <= 12 ? i.ton : null, note: txt(i.note, 300), rub: txt(i.rub, 60), deb: Number.isFinite(+i.deb) && +i.deb > 0 && +i.deb < 36000 ? Math.round(+i.deb) : 0 });
  const propre = (o, id) => { if (!o || !Array.isArray(o.items)) throw new Error('liste'); return { id: id || (/^l\d{10,16}$/.test(o.id) ? o.id : 'l' + Date.now()), nom: txt(o.nom, 80) || 'Programme', date: /^\d{4}-\d\d-\d\d$/.test(o.date) ? o.date : '', info: txt(o.info, 2000), genre: o.genre === 'dossier' ? 'dossier' : '', items: o.items.slice(0, o.genre === 'dossier' ? 1000 : 80).map(ligne), u: +o.u || 0 }; };
  /* Forme rangée dans le compte : sans les valeurs par défaut, pour tenir dans un document même avec mille lignes */
  const nette = l => { const o = propre(l, l.id); o.items = o.items.map(i => { const r = {}; for (const k in i) if (k === 'n' || i[k] !== '' && i[k] !== null && i[k] !== 0) r[k] = i[k]; return r; }); if (!o.genre) delete o.genre; return o; }, texte = l => { const { u, id, ...o } = propre(l, l.id); return JSON.stringify(o); };
  const nouvelle = (nom, date) => ({ id: 'l' + Date.now(), nom: nom || 'Nouveau programme', date: date || '', info: '', items: [] });
  const ajouter = (l, s) => { l.items.push(ligne({ id: s?.id || '', t: s?.title || 'Moment sans chant', rub: l.items.at(-1)?.rub })); return l; };
  /* Un chant déplacé prend la rubrique de la ligne qu'il dépasse ; s'il change de rubrique, il ne dépasse personne */
  const deplacer = (l, i, d) => { const j = i + d; if (j < 0 || j >= l.items.length) return l; const a = l.items[i], b = l.items[j]; if ((a.rub || '') !== (b.rub || '')) { a.rub = b.rub; return l; } l.items[i] = b; l.items[j] = a; return l; };

  /* ---- Lecture d'un message ---- */
  const plat = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  const video = t => { const m = t.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/|v\/))([\w-]{11})(?![\w-])/i); return m && m[1]; };
  const LIEN = /https?:\/\/\S+|\b(?:www\.)?(?:youtu\.be|youtube\.com)\/\S+/gi;
  /* Durée écrite en clair : « 5 minutes 46 secondes », « 5:46 », « 5 min », « 1h02m03 ». Rend des secondes, ou null. */
  const secondes = t => { const p = plat(t).replace(/[*_~]/g, '').replace(/^\s*(?:a partir de|commence a|debut(?: a)?|des|depuis|vers|a)\s+/, '').trim(); let m = p.match(/^(?:(\d{1,2})\s*:\s*)?(\d{1,2})\s*:\s*(\d{2})$/); if (m) return (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3]; m = p.match(/^(?:(\d{1,2})\s*(?:h|heures?)\s*)?(?:(\d{1,3})\s*(?:minutes?|mins?|mn|m|['’])\s*)?(?:(?:et\s+)?(\d{1,2})\s*(?:secondes?|secs?|s|["”]|['’]{2})?)?$/); return m && (m[1] || m[2]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : null; };
  const net = t => t.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/[\p{Extended_Pictographic}\ufe0f\u200d\u20e3]/gu, ' ').replace(/[*~`]/g, '').replace(/(^|[\s(\[])_+|_+(?=$|[\s)\].,:;!?])/g, '$1').replace(/^\s*(?:[-–—•·>]+|\d{1,2}\s*[.)\]–-])\s*/, '').replace(/\s*\+\s*/g, ' + ').replace(/\s+/g, ' ').replace(/[\s:+–—-]+$/, '').trim();
  /* Date du message. Sans année, celle qui tombe le bon jour de la semaine et le plus près d'aujourd'hui. */
  function quand(t, auj) {
    const p = plat(t), an0 = auj.getFullYear(), J = '(?:(' + JOURS.join('|') + ')\\s+(?:le\\s+)?)?'; let m = p.match(new RegExp(J + '(\\d{1,2})(?:er)?\\s+(' + MOIS.join('|') + ')(?:\\s+(\\d{4}))?')), j, mo, an, js;
    if (m) { js = m[1]; j = +m[2]; mo = MOIS.indexOf(m[3]); an = m[4]; } else if ((m = p.match(new RegExp(J + '\\b(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{4}|\\d{2}))?\\b'))) && (m[1] || m[4] || /programme|culte|repetition/.test(p))) { js = m[1]; j = +m[2]; mo = +m[3] - 1; an = m[4] && (m[4].length === 2 ? '20' + m[4] : m[4]); } else return null;
    const essai = a => { const d = new Date(a, mo, j, 12); return d.getMonth() === mo && d.getDate() === j ? d : null; }; let C = (an ? [+an] : [an0 - 1, an0, an0 + 1]).map(essai).filter(Boolean); if (js && !an) { const K = C.filter(d => d.getDay() === JOURS.indexOf(js)); if (K.length) C = K; }
    const cout = d => { const e = (d - auj) / 864e5; return e >= -3 ? Math.abs(e) : -4 * e; }; return C.sort((a, b) => cout(a) - cout(b))[0] || null;
  }
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), enClair = d => { const s = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
  const dimanche = auj => { const d = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate(), 12); d.setDate(d.getDate() + (7 - d.getDay()) % 7); return d; };
  const CONNUS = /^(?:temps d[e’'] ?)?(?:celebration|adoration|louanges?|offrandes?|dimes?|sainte?[ -]cene|cene|communion|entree|ouverture|introduction|sortie|cloture|fin|priere|intercession|benediction|appel|special|chorale|interlude|medley|reponse|proclamation)s?\b[^.!?]{0,40}$/;
  /* Message reçu (WhatsApp…) → {nom, date, sur, info, items}. Le titre d'un chant est la ligne au-dessus de son lien, ou le texte de la même ligne. sur : faux si la date n'était pas dans le message. */
  function lire(message, auj = new Date()) {
    const L = String(message).slice(0, 20000).split(/\r?\n/).map(x => x.replace(/^\s*\[\d{1,2}[/.]\d{1,2}[/.]\d{2,4}[^\]]{0,16}\]\s*[^:]{1,60}:\s?/, '').replace(/^\s*\d{1,2}\/\d{1,2}\/\d{2,4},? (?:à )?\d{1,2}:\d{2} - [^:]{1,60}: /, '').trim()).filter(Boolean).map(x => { const v = video(x), reste = x.replace(LIEN, ' ').trim(); return { x, v, url: !v && /https?:\/\//i.test(x), reste: v ? net(reste) : '', brut: reste, gras: /^\*[^*]+\*\s*:?$/.test(x), ital: /^_[^_]+_\s*:?$/.test(x) }; });
    let date = null, kd = -1; L.some((l, i) => { if (l.v || l.url) return false; const d = quand(l.x, auj); if (d) { date = d; kd = i; } return !!d; });
    // Blocs : un intertitre, puis ses lignes
    const seul = l => l && l.v && !/\p{L}{2}/u.test(l.reste), B = [{ t: '', L: [] }];
    L.forEach((l, i) => { if (i === kd && !l.v) return; const s = L[i + 1], court = net(l.x).length <= 48; if (!l.v && !l.url && court && !seul(s) && (l.gras || l.ital || /:$/.test(l.x) || CONNUS.test(plat(net(l.x))))) B.push({ t: net(l.x), L: [] }); else B.at(-1).L.push(l); });
    const items = [], info = [];
    for (const b of B) {
      const musique = b.L.some(l => l.v) || b.t && CONNUS.test(plat(b.t)); if (!musique) { const x = b.L.map(l => l.x.replace(/[*_~](?=\S)|(?<=\S)[*_~]/g, '')).filter(x => !/^(?:bonjour|bonsoir|salut|shalom|coucou|hello)\b[^.!?]{0,40}$/i.test(x)); if (x.length) info.push((b.t ? b.t + ' : ' : '') + x.join('\n')); continue; }
      let attente = null, avant = null; const dessous = seul(b.L[0]) && !b.L.at(-1).v && !b.L.at(-1).url; /* titres écrits sous les liens */ const pose = (t, l) => { let deb = 0; t = net(t.replace(/[([{]([^)\]}]{1,60})[)\]}]/g, (g, c) => { const s = secondes(c); if (s == null) return g; deb = s; return ' '; })); if (!deb && l) { const m = l.x.match(/[?&](?:t|start)=((?:\d+h)?(?:\d+m)?\d*s?)/i); if (m) { const k = m[1].match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?/i); deb = (+k[1] || 0) * 3600 + (+k[2] || 0) * 60 + (+k[3] || 0); } } const i = ligne({ id: l ? 'yt-' + l.v : '', t: t || 'Chant sans titre', rub: b.t, deb }); items.push(i); avant = i; };
      b.L.forEach((l, k) => {
        if (l.v) { if (/\p{L}{2}/u.test(l.reste)) { if (attente) pose(attente, null); pose(l.brut, l); } else { const s = b.L[k + 1]; if (dessous && s && !s.v && !s.url) { pose(s.x, l); s.pris = 1; } else if (attente) pose(attente, l); else if (avant && k && b.L[k - 1].v) pose(avant.t + ' (autre version)', l); else pose('', l); } attente = null; return; }
        if (l.pris) return; if (l.url) { if (attente) { pose(attente, null); attente = null; } info.push(l.x); return; }
        if (attente) pose(attente, null); attente = null; const suit = seul(b.L[k + 1]), t = net(l.x); if (suit || b.t && t.length <= 70 && /\p{L}{2}/u.test(t) && !/[.!?…]\s*$|:\s/.test(l.x)) attente = l.x; else info.push(l.x.replace(/[*_~]/g, ''));
      }); if (attente) pose(attente, null);
    }
    const d = date || dimanche(auj); return { nom: enClair(d), date: iso(d), sur: !!date, info: info.join('\n\n').trim().slice(0, 2000), items: items.slice(0, 80) };
  }
  /* Le message d'un programme déjà créé a changé : nouvel ordre et nouveaux chants, en gardant ton du jour, consignes et noms retouchés. Un chant retiré du message reste à la fin s'il portait une consigne ou un ton. */
  function reprendre(l, m) {
    const cle = i => (i.id || plat(i.t)) + '@' + (i.deb || 0), V = new Map(l.items.map(i => [cle(i), i])), S = new Map(l.items.filter(i => i.id).map(i => [i.id, i])), pris = new Set(), N = m.items.map(i => { let o = V.get(cle(i)); if (!o && i.id) { o = S.get(i.id); if (o && m.items.filter(x => x.id === i.id).length > 1) o = null; } if (!o || pris.has(o.n)) return { ...i }; pris.add(o.n); return { ...i, n: o.n, ton: o.ton, note: o.note, t: o.t, id: o.id || i.id }; });
    const reste = l.items.filter(i => !pris.has(i.n) && (i.note || i.ton != null)).map(i => ({ ...i, rub: 'Retirés du message' })), partis = l.items.filter(i => !pris.has(i.n)).length - reste.length;
    return { ...l, items: [...N, ...reste].slice(0, 80), info: m.info || l.info || '', ajoutes: N.length - pris.size, partis };
  }
  return { propre, nette, texte, nouvelle, ajouter, deplacer, num, lire, reprendre, video, secondes, quand, enClair };
})();
if (typeof module !== 'undefined') module.exports = NpListe;
