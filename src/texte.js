// Petites fonctions de nettoyage et de comparaison de texte.

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ecirc: 'ê', ccedil: 'ç', rsquo: '’', laquo: '«', raquo: '»', bull: '•', ndash: '–', mdash: '—', hellip: '…', euro: '€' };

function decoder(texte) {
  return texte.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, code) => {
    if (code[0] !== '#') return ENTITES[code.toLowerCase()] ?? tout;
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

/** Transforme du HTML (ou du texte) en texte lisible, paragraphes conservés. */
export function enTexte(html) {
  let t = String(html ?? '');
  // Certaines annonces arrivent avec leurs balises elles-mêmes échappées.
  if (/&lt;\/?(p|br|ul|li|div|strong)/i.test(t)) t = decoder(t);
  t = t
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|tr)>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '');
  return decoder(t)
    .replace(/\r/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const sansAccent = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const mots = (t) => sansAccent(t).replace(/[^a-z0-9+#]+/g, ' ').trim().split(' ').filter(Boolean);

const FORMES = new Set(['sas', 'sasu', 'sarl', 'sa', 'eurl', 'sci', 'scop', 'groupe', 'group', 'france']);
export function cleEntreprise(nom) {
  const tous = mots(nom);
  const utiles = tous.filter((m) => !FORMES.has(m));
  return (utiles.length ? utiles : tous).join('');
}

const BRUIT = new Set(['h', 'f', 'x', 'hf', 'fh', 'nb', 'd', 'de', 'du', 'des', 'la', 'le', 'les', 'l', 'en', 'un', 'une', 'et', 'a', 'au', 'e', 'se', 'euse', 'eur', 'alternance', 'alternant', 'alternante', 'apprentissage', 'apprenti', 'apprentie', 'stage', 'stagiaire', 'cdi', 'cdd', 'contrat', 'poste', 'offre']);
export function motsTitre(titre) {
  const t = sansAccent(titre)
    .replace(/full[\s-]*stack/g, 'fullstack')
    .replace(/front[\s-]*end/g, 'frontend')
    .replace(/back[\s-]*end/g, 'backend')
    .replace(/developpeu(r|se)(?:[\s·./(-]*(?:se|euse|r)\b\)?)?|developer|developper|\bdev\b/g, 'developpeur')
    .replace(/ingenieure?(?:[·./(]e\)?)?/g, 'ingenieur');
  return new Set(mots(t).filter((m) => !BRUIT.has(m)));
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let commun = 0;
  for (const x of a) if (b.has(x)) commun++;
  return commun / (a.size + b.size - commun);
}

// Chaque texte est comparé à beaucoup d'autres : on garde son découpage.
const decoupes = new Map();
function suites(texte) {
  if (decoupes.has(texte)) return decoupes.get(texte);
  if (decoupes.size > 5000) decoupes.clear();
  const m = mots(texte);
  const s = new Set();
  for (let i = 0; i + 4 <= m.length; i++) s.add(m.slice(i, i + 4).join(' '));
  decoupes.set(texte, s);
  return s;
}

/** Part du texte le plus court retrouvée dans l'autre (0 à 1), ou null si trop court pour juger. */
export function inclusion(a, b) {
  const sa = suites(a);
  const sb = suites(b);
  const min = Math.min(sa.size, sb.size);
  if (min < 12) return null;
  let commun = 0;
  for (const x of sa) if (sb.has(x)) commun++;
  return commun / min;
}
