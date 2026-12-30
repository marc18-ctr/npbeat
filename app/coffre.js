/* NpBeat, coffre : limites de ce qui entre, et sauvegarde protégée par un mot de passe. Fonctions sans écran. Tests : node test/coffre.test.js
   Chiffrement : AES-256-GCM, clé tirée du mot de passe par PBKDF2-SHA-256 (600 000 tours, sel de 16 octets, neuf à chaque fois). Tout vient du navigateur (WebCrypto).
   Le mot de passe n'est gardé nulle part : perdu, la sauvegarde ne peut plus être ouverte, par personne. */
const NpCoffre = (() => {
  const LIEN = 2e5, GRILLE = 3e6, FICHIER = 13e7, SON = 4e8, DUREE = 900, TOURS = 6e5;
  /* Décompresse en comptant : s'arrête dès que la limite est passée, au lieu de tout remplir puis de vérifier */
  async function gonfler(t, max = GRILLE) {
    if (typeof t !== 'string' || t.length > LIEN || !/^[\w-]+$/.test(t)) throw new Error('lien');
    const u = Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), L = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), P = []; let n = 0;
    for (;;) { const { value, done } = await L.read(); if (done) break; n += value.length; if (n > max) { L.cancel().catch(() => {}); throw new Error('trop grand'); } P.push(value); }
    return new Blob(P).text();
  }
  const b64 = u => { let t = ''; for (let i = 0; i < u.length; i += 24576) t += btoa(String.fromCharCode.apply(null, u.subarray(i, i + 24576))); return t; }, de64 = t => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < u.length; i++) u[i] = s.charCodeAt(i); return u; };
  const cle = async (mdp, sel, tours, usage) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations: tours }, await crypto.subtle.importKey('raw', new TextEncoder().encode(mdp.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, [usage]);
  const TITRE = new TextEncoder().encode('npbeat-coffre-1');
  async function fermer(txt, mdp) { const sel = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: TITRE }, await cle(mdp, sel, TOURS, 'encrypt'), new TextEncoder().encode(txt)); return JSON.stringify({ app: 'npbeat-coffre', v: 1, tours: TOURS, sel: b64(sel), iv: b64(iv), d: b64(new Uint8Array(c)) }); }
  /* Rend le texte, ou lève 'mot de passe' si la clé ne va pas ou si le fichier a été modifié : les deux cas ne se distinguent pas */
  async function ouvrir(o, mdp) {
    if (o?.app !== 'npbeat-coffre' || o.v !== 1 || !(o.tours >= 1e5 && o.tours <= 5e6) || typeof o.d !== 'string') throw new Error('format');
    const sel = de64(o.sel), iv = de64(o.iv); if (sel.length !== 16 || iv.length !== 12) throw new Error('format');
    try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: TITRE }, await cle(mdp, sel, o.tours, 'decrypt'), de64(o.d))); } catch { throw new Error('mot de passe'); }
  }
  /* Phrase trop facile : courte, ou un seul caractère répété. Pas de règle de majuscule ou de chiffre : la longueur protège mieux. */
  const faible = m => m.normalize('NFKC').length < 12 || new Set(m).size < 5;
  /* Durée annoncée par le fichier, lue sans le décoder. NaN si le navigateur ne la connaît pas. */
  const duree = b => new Promise(ok => { const a = new Audio(), u = URL.createObjectURL(b), fin = v => { clearTimeout(t); a.onloadedmetadata = a.onerror = null; a.removeAttribute('src'); a.load(); URL.revokeObjectURL(u); ok(v); }, t = setTimeout(() => fin(NaN), 4000); a.preload = 'metadata'; a.onloadedmetadata = () => fin(Number.isFinite(a.duration) ? a.duration : NaN); a.onerror = () => fin(NaN); a.src = u; });
  /* Lève 'long' ou 'gros' avant que le moindre son ne soit décodé */
  async function sonAdmis(b, max = DUREE) { if (b.size > SON) throw new Error('gros'); const d = await duree(b); if (d > max + 1) throw new Error('long'); return d; }
  return { LIEN, GRILLE, FICHIER, SON, DUREE, gonfler, fermer, ouvrir, faible, duree, sonAdmis };
})();
if (typeof module !== 'undefined') module.exports = NpCoffre;
