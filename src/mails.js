// Offres reçues par mail. Le script Gmail d'Annabelle dépose les mails d'un seul dossier, l'application en tire les offres.
// Les liens sont conservés, jamais ouverts : les sites d'emploi l'interdisent.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ecrireValeur, enJson, lireValeur, requete } from './base.js';
import { extraireOffres, iaPrete } from './ia.js';
import { semblePertinent } from './extraction.js';
import { cleEntreprise, enTexte, sansAccent } from './texte.js';

/* ---------- Dépôt ---------- */

export async function jetonMails() {
  const garde = await lireValeur('jetonMails');
  if (garde) return garde;
  await requete("insert into valeurs values ('jetonMails', $1::jsonb) on conflict (cle) do nothing", [enJson(randomBytes(24).toString('base64url'))]);
  return lireValeur('jetonMails');
}

export async function jetonMailsJuste(entete) {
  const attendu = Buffer.from(`Bearer ${await jetonMails()}`);
  const recu = Buffer.from(String(entete ?? ''));
  return recu.length === attendu.length && timingSafeEqual(recu, attendu);
}

const idPropre = (x) => String(x ?? '').slice(0, 200);

/** Parmi ces mails, ceux qui n'ont jamais été déposés. */
export async function mailsInconnus(ids) {
  const liste = [...new Set((Array.isArray(ids) ? ids : []).slice(0, 5000).map(idPropre).filter(Boolean))];
  const connus = new Set((await requete('select id from mails where id = any($1::text[])', [liste])).map((l) => l.id));
  return liste.filter((id) => !connus.has(id));
}

export async function deposerMails(mails) {
  const lignes = (Array.isArray(mails) ? mails : []).slice(0, 50).filter((m) => m?.id).map((m) => ({
    id: idPropre(m.id),
    contenu: { de: String(m.de ?? '').slice(0, 200), sujet: String(m.sujet ?? '').slice(0, 300), date: Number.isNaN(Date.parse(m.date)) ? '' : new Date(m.date).toISOString(), corps: String(m.corps ?? '').slice(0, 600000) },
  }));
  if (lignes.length) await requete("insert into mails (id, contenu) select x->>'id', x->'contenu' from jsonb_array_elements($1::jsonb) x on conflict (id) do nothing", [enJson(lignes)]);
  return lignes.length;
}

export async function etatMails() {
  const [l] = await requete('select count(*)::int as recus, count(contenu)::int as attente from mails');
  return l;
}

/* ---------- Lecture ---------- */

const SITES = [['linkedin', 'LinkedIn'], ['indeed', 'Indeed'], ['hellowork', 'HelloWork'], ['glassdoor', 'Glassdoor'], ['welcometothejungle', 'Welcome to the Jungle'], ['wttj', 'Welcome to the Jungle'], ['apec', 'Apec'], ['jobteaser', 'JobTeaser'], ['meteojob', 'Meteojob'], ['cadremploi', 'Cadremploi'], ['monster', 'Monster'], ['francetravail', 'France Travail'], ['labonnealternance', 'La bonne alternance']];

function siteDe(lien, de) {
  let hote = '';
  try { hote = new URL(lien).hostname; } catch { /* mail sans lien */ }
  for (const source of [hote, String(de).split('@').pop()]) {
    const mots = sansAccent(source).split(/[^a-z0-9]+/);
    const s = SITES.find(([m]) => mots.includes(m));
    if (s) return s[1];
  }
  return String(de).match(/@(?:[\w-]+\.)*([\w-]+)\.\w+/)?.[1] ?? 'Mail';
}

/** Lien stable quand le site le permet : le même poste a un lien de suivi différent dans chaque mail. */
export function lienPropre(lien) {
  let u;
  try { u = new URL(lien); } catch { return { lien: '', numero: '' }; }
  if (/(^|\.)linkedin\.com$/.test(u.hostname)) {
    const id = u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/)?.[1] ?? u.searchParams.get('currentJobId');
    if (id) return { lien: `https://www.linkedin.com/jobs/view/${id}/`, numero: `linkedin:${id}` };
  }
  if (/(^|\.)indeed\.com$/.test(u.hostname)) {
    const id = u.searchParams.get('jk') ?? u.searchParams.get('vjk');
    if (/^[0-9a-f]{12,}$/i.test(id ?? '')) return { lien: `https://fr.indeed.com/viewjob?jk=${id}`, numero: `indeed:${id}` };
  }
  if (/(^|\.)glassdoor\.\w+$/.test(u.hostname)) {
    const id = u.searchParams.get('jobListingId') ?? u.searchParams.get('jl');
    if (/^\d{6,}$/.test(id ?? '')) return { lien, numero: `glassdoor:${id}` };
  }
  if (/(^|\.)hellowork\.com$/.test(u.hostname)) {
    const id = u.pathname.match(/\/emplois\/(\d{5,})\.html/)?.[1];
    if (id) return { lien: `https://www.hellowork.com/fr-fr/emplois/${id}.html`, numero: `hellowork:${id}` };
  }
  return { lien, numero: '' };
}

const SORTIE = /d[ée]sabonn|d[ée]sinscri|unsubscribe|confidentialit|privacy|mentions l[ée]gales|g[ée]rer (?:mes|vos|les) alertes|aide\b/i;

/** Mail -> texte lisible où chaque lien est remplacé par un numéro. */
export function lireMail(corps) {
  const liens = [];
  const numeroter = (url) => {
    const i = liens.findIndex((l) => l.url === url);
    return i >= 0 ? i : liens.push({ url, texte: '' }) - 1;
  };
  let t = String(corps ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<head[\s\S]*?<\/head>/gi, '');
  if (/<\w+[^>]*>/.test(t)) {
    t = t.replace(/<img\b[^>]*?\balt\s*=\s*"([^"]*)"[^>]*>/gi, ' $1 ')
      .replace(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi, (tout, a, b, dedans) => {
        const url = enTexte(a ?? b);
        const libelle = enTexte(dedans).replace(/\s+/g, ' ');
        if (!/^https?:\/\//i.test(url) || SORTIE.test(libelle)) return dedans;
        const n = numeroter(url);
        if (libelle.length > liens[n].texte.length) liens[n].texte = libelle;
        return `${dedans} [lien ${n}] `;
      })
      .replace(/<\/(td|th|table|a)>/gi, '\n');
  } else {
    t = t.replace(/https?:\/\/[^\s<>"')\]]+/g, (url) => `[lien ${numeroter(url)}]`);
  }
  return { texte: enTexte(t).replace(/[\u200b-\u200f\u034f\u00ad\ufeff]/g, '').replace(/\n\s*\n+/g, '\n').slice(0, 30000), liens };
}

/** Sans IA : seuls les liens dont le libellé ressemble à un poste. Le reste de la fiche se complète à la main. */
const parRegles = ({ liens }) => liens.map((l, lien) => ({ lien, titre: l.texte.slice(0, 150), pertinent: l.texte.length < 150 && semblePertinent(l.texte) }));

/** Offres d'un mail, au format des autres sources. Un mail importé avec ses offres déjà relevées et triées ne coûte aucun appel à l'IA. */
export async function offresDuMail(reglages, mail, finAvant) {
  const lu = mail.offres ? { liens: mail.offres.map((o) => ({ url: o.url })) } : lireMail(mail.corps);
  const ia = Boolean(mail.offres) || iaPrete(reglages);
  const trouvees = mail.offres ? mail.offres.map((o, lien) => ({ ...o, lien })) : ia ? await extraireOffres(reglages, { ...mail, texte: lu.texte }, finAvant) : parRegles(lu);
  const court = (v, n) => enTexte(v).replace(/\s+/g, ' ').slice(0, n);
  return trouvees.filter((o) => court(o.titre, 200) && (ia || o.pertinent)).map((o) => {
    const { lien, numero } = lienPropre(lu.liens[o.lien]?.url ?? '');
    const titre = court(o.titre, 200);
    const entreprise = court(o.entreprise, 120);
    const ville = court(o.ville, 100);
    const site = siteDe(lien, mail.de);
    const empreinte = createHash('sha256').update([site, sansAccent(titre), cleEntreprise(entreprise), sansAccent(ville)].join('|')).digest('hex').slice(0, 24);
    return {
      ia, horsCible: !o.pertinent, titre, entreprise, ville,
      contratIndice: o.contrat && o.contrat !== 'Inconnu' ? o.contrat : '',
      experience: court(o.experience, 40),
      salaire: court(o.salaire, 80),
      contact: '',
      publications: [{ cle: `mail:${numero || empreinte}`, site, url: lien, texte: '', date: mail.date, partiel: true }],
    };
  });
}

export const mailsEnAttente = () => requete('select id, contenu from mails where contenu is not null order by contenu->>\'date\' desc, id');

/** Une fois lu, il ne reste du mail que son identifiant, pour ne pas le relire. */
export const oublierMail = (id) => requete('update mails set contenu = null where id = $1', [id]);

export const noterLecture = (bilan) => ecrireValeur('mails', { date: new Date().toISOString(), ...bilan });
