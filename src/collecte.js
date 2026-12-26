// Un passage complet : sources -> lecture -> doublons -> analyse IA.
import { randomUUID } from 'node:crypto';
import { Carnet, ecrireValeur, enJson, lireReglages, lireValeur, requete } from './base.js';
import { comparer, fusionner } from './doublons.js';
import { rangerStack, semblePertinent, trouverContact, trouverContrat, trouverExperience, trouverStack } from './extraction.js';
import { adresseEntreprise, commune, distanceKm, geocoder, lieuVague } from './geo.js';
import { analyser, essaisIA, iaPrete, iaUtilisees, memesOffres, QuotaAtteint } from './ia.js';
import { composer, envoyer } from './notifications.js';
import * as francetravail from './sources/francetravail.js';
import * as labonnealternance from './sources/labonnealternance.js';
import * as adzuna from './sources/adzuna.js';
import { ApiFermee } from './sources/francetravail-acces.js';
import * as labonneboite from './sources/labonneboite.js';
import { mailsEnAttente, noterLecture, offresDuMail, oublierMail } from './mails.js';
import { actualiserSocietes, societesPretes } from './societes.js';

const SOURCES = [
  { nom: 'France Travail', prete: (c) => c.francetravailId && c.francetravailSecret, ...francetravail },
  { nom: 'La bonne alternance', prete: (c) => c.labonnealternance, ...labonnealternance },
  { nom: 'Adzuna', prete: (c) => c.adzunaId && c.adzunaCle, ...adzuna },
];

export const sourcesPretes = (reglages) => SOURCES.map((s) => ({ nom: s.nom, prete: Boolean(s.prete(reglages.cles)) }));

const PAUSE_IA = Number(process.env.PAUSE_IA_MS ?? 5000);
// En ligne, une fonction s'arrête à 5 minutes : on s'interrompt proprement avant, la suite reprend au passage suivant.
const DUREE_MAX = process.env.VERCEL ? 215000 : Infinity;
const BAIL = 180000;

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Le texte corrigé à la main passe avant les autres, sinon le plus long. */
const texteDe = (o) => o.publications.find((p) => p.corrige)?.texte ?? o.publications.reduce((m, p) => (p.texte.length > m.length ? p.texte : m), '');
const nombre = (x) => (x === null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

// Un même site s'écrit différemment selon la source (« HELLOWORK », « Hellowork »).
const SITES = ['HelloWork', 'LinkedIn', 'Indeed', 'Glassdoor', 'Welcome to the Jungle', 'Apec', 'France Travail', 'La bonne alternance', 'Meteojob', 'Monster', 'JobTeaser', 'Cadremploi', 'RegionsJob'];
const cleSite = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
const nomSite = (nom) => SITES.find((s) => cleSite(s) === cleSite(nom)) ?? nom;
const ranger = (publications) => publications.map((p) => ({ ...p, site: nomSite(p.site) }));

/** Annonce brute d'une source -> ligne du tableau, avec la seule lecture par règles. */
export function preparer(brute) {
  const texte = texteDe(brute);
  return {
    id: randomUUID(),
    titre: brute.titre.trim() || 'Sans intitulé',
    entreprise: (brute.entreprise ?? '').trim(),
    adresse: brute.adresse ?? '',
    ville: brute.ville ?? '',
    lat: nombre(brute.lat),
    lon: nombre(brute.lon),
    contrat: trouverContrat(brute.titre, texte, brute.contratIndice),
    ...trouverStack(`${brute.titre}\n${texte}`),
    experience: brute.experience || trouverExperience(texte),
    salaire: brute.salaire ?? '',
    secteur: '',
    effectif: '',
    contact: brute.contact || trouverContact(texte),
    note: '',
    statut: 'active',
    lu: false,
    favori: false,
    ia: false,
    modifies: [],
    pasDoublonDe: [],
    ajouteeLe: new Date().toISOString(),
    publieeLe: brute.publications.map((p) => p.date).filter(Boolean).sort()[0] ?? '',
    publications: ranger(brute.publications),
  };
}

async function situer(o, centre) {
  if (o.lat === null && (o.adresse || o.ville)) {
    const g = await (o.adresse ? geocoder(o.adresse) : commune(o.ville, centre)).catch(() => null);
    if (g) Object.assign(o, { lat: g.lat, lon: g.lon, ville: o.adresse ? o.ville || g.ville : g.ville });
  }
  if (o.entreprise && (!o.adresse || !o.secteur)) {
    const e = await adresseEntreprise(o.entreprise, o.ville).catch(() => null);
    if (!e) return;
    o.secteur ||= e.secteur;
    o.effectif ||= e.effectif;
    if (!o.adresse && e.adresse) Object.assign(o, { adresse: e.adresse, ville: o.ville || e.ville, ...(e.lat && e.lon ? { lat: e.lat, lon: e.lon } : {}) });
  }
}

/** Ajoute une ligne, ou la fusionne avec l'offre identique déjà connue (même supprimée). */
export function inserer(carnet, o) {
  o.doutes = [];
  for (const autre of carnet.offres) {
    const avis = comparer(autre, o);
    if (avis === 'oui') {
      const avant = texteDe(autre).length;
      fusionner(autre, o);
      if (texteDe(autre).length > avant * 1.3) autre.ia = false;
      return { offre: autre, nouvelle: false };
    }
    if (avis === 'peut-etre' && o.doutes.length < 5) o.doutes.push(autre.id);
  }
  carnet.offres.push(o);
  return { offre: o, nouvelle: true };
}

function appliquerAnalyse(o, a) {
  const texte = texteDe(o).toLowerCase();
  const mettre = (champ, valeur) => { if (valeur && !o.modifies.includes(champ)) o[champ] = valeur; };
  const s = rangerStack(a);
  if (s.front.length + s.back.length + s.outils.length) for (const c of ['front', 'back', 'outils']) if (!o.modifies.includes(c)) o[c] = s[c];
  if (a.contrat !== 'Inconnu') mettre('contrat', a.contrat);
  mettre('experience', String(a.experience ?? '').slice(0, 40));
  mettre('salaire', String(a.salaire ?? '').slice(0, 80));
  if (!o.entreprise) mettre('entreprise', String(a.entreprise ?? '').slice(0, 100));
  if (!o.ville) mettre('ville', String(a.ville ?? '').slice(0, 80));
  if (o.titre === 'Sans intitulé') mettre('titre', String(a.titre ?? '').slice(0, 150));
  // Un contact n'est gardé que s'il figure vraiment dans l'annonce.
  const contact = String(a.contact ?? '').split(/[·,;|\n]/).map((x) => x.trim()).filter((x) => x.length > 2 && texte.includes(x.toLowerCase()));
  if (!o.contact && contact.length) mettre('contact', contact.join(' · '));
  if (!a.pertinent && o.statut === 'active' && !o.manuelle && !o.modifies.length) Object.assign(o, { statut: 'ecartee', motif: 'Métier hors cible' });
  o.ia = true;
}

/** L'IA lit les annonces pas encore analysées, puis tranche les doublons douteux. Renvoie false s'il en reste faute de temps. */
async function passerIA(carnet, reglages, { ids = null, finAvant = Infinity, avancer = async () => {} } = {}) {
  if (!iaPrete(reglages)) return true;
  const ollama = reglages.iaFournisseur === 'ollama';
  const pourIA = (o) => ({ ...o, texte: texteDe(o) });
  const parLot = ollama ? 1 : 6;
  const attendre = () => pause(ollama ? 0 : PAUSE_IA);

  const aLire = carnet.offres.filter((o) => !o.ia && (ids ? ids.includes(o.id) && o.statut !== 'supprimee' : o.statut === 'active'));
  for (let i = 0; i < aLire.length; i += parLot) {
    if (Date.now() > finAvant) return false;
    await avancer(`Lecture par l'IA : ${i} sur ${aLire.length}`);
    if (i) await attendre();
    const lot = aLire.slice(i, i + parLot);
    for (const a of await analyser(reglages, lot.map(pourIA), finAvant)) {
      const sansVille = !lot[a.numero].ville;
      appliquerAnalyse(lot[a.numero], a);
      if (sansVille && lot[a.numero].ville) await situer(lot[a.numero], reglages.centre);
    }
    await carnet.enregistrer();
  }
  if (ids) return true;

  const remplacees = new Map();
  const trouver = (id) => {
    while (remplacees.has(id)) id = remplacees.get(id);
    return carnet.offres.find((o) => o.id === id);
  };
  for (;;) {
    const paires = [];
    for (const b of [...carnet.offres]) {
      while (b.doutes?.length && paires.length < 8) {
        const a = trouver(b.doutes.pop());
        if (a && a !== b && comparer(a, b) !== 'non' && !paires.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) paires.push([a, b]);
      }
    }
    if (!paires.length) break;
    const remettre = () => { for (const [a, b] of paires) b.doutes.push(a.id); };
    if (Date.now() > finAvant) { remettre(); return false; }
    await avancer('Vérification des doublons');
    await attendre();
    let avis;
    try {
      avis = await memesOffres(reglages, paires.map(([a, b]) => [pourIA(a), pourIA(b)]), finAvant);
    } catch (e) {
      remettre();
      throw e;
    }
    for (const { numero, meme_offre } of avis) {
      const [a, b] = paires[numero];
      if (!carnet.offres.includes(a) || !carnet.offres.includes(b)) continue;
      if (meme_offre) {
        fusionner(a, b);
        a.doutes = [...new Set([...(a.doutes ?? []), ...b.doutes])];
        carnet.retirer(b, a);
        remplacees.set(b.id, a.id);
      } else {
        a.pasDoublonDe.push(b.id);
      }
    }
    await carnet.enregistrer();
  }
  await carnet.enregistrer();
  return true;
}

/* ---------- Passage complet ---------- */

export async function lireEtat() {
  const e = await lireValeur('collecte');
  return e && e.jusqua > Date.now() ? { enCours: true, etape: e.etape } : { enCours: false, etape: '' };
}

/** Un seul passage à la fois. Le bail expire seul si le serveur est coupé en plein travail. */
async function prendreVerrou() {
  const jeton = randomUUID();
  const etat = (etape, duree) => enJson({ jeton, etape, jusqua: Date.now() + duree });
  const pris = await requete(`insert into valeurs values ('collecte', $1::jsonb)
    on conflict (cle) do update set valeur = excluded.valeur where (valeurs.valeur->>'jusqua')::bigint < $2 returning cle`, [etat('Recherche', BAIL), Date.now()]);
  if (!pris.length) return null;
  const ecrire = (etape, duree) => requete("update valeurs set valeur = $1::jsonb where cle = 'collecte' and valeur->>'jeton' = $2", [etat(etape, duree), jeton]);
  let dernier = 0;
  return {
    avancer: async (etape) => {
      if (Date.now() - dernier < 1500) return;
      dernier = Date.now();
      await ecrire(etape, BAIL);
    },
    rendre: () => ecrire('', -1),
  };
}

const direErreur = (e) => (e.name === 'TimeoutError' ? 'pas de réponse' : e.message === 'fetch failed' ? 'site injoignable' : e.message);

async function parcourir(source, carnet, reglages, { finAvant, avancer }) {
  const ligne = { nom: source.nom, trouvees: 0, nouvelles: 0, erreur: '', incomplete: false };
  try {
    await avancer(`Recherche sur ${source.nom}`);
    const brutes = await source.chercher({ cles: reglages.cles, mots: reglages.mots, centre: reglages.centre, rayon: reglages.rayon });
    ligne.trouvees = brutes.length;
    await carnet.recharger();
    const connues = new Map(carnet.offres.flatMap((o) => o.publications.map((p) => [p.cle, o])));
    const aSituer = [];
    for (const brute of brutes) {
      const connue = brute.publications.map((p) => connues.get(p.cle)).find(Boolean);
      if (connue) {
        for (const p of ranger(brute.publications)) if (!connue.publications.some((x) => x.cle === p.cle)) connue.publications.push(p);
      } else if (semblePertinent(brute.titre)) {
        aSituer.push(preparer(brute));
      }
    }
    for (let i = 0; i < aSituer.length; i += 4) {
      if (Date.now() > finAvant) { ligne.incomplete = true; break; }
      await avancer(`${source.nom} : ${i} sur ${aSituer.length}`);
      const lot = aSituer.slice(i, i + 4);
      await Promise.all(lot.map(situer));
      for (const o of lot) {
        const km = distanceKm(o, reglages.centre);
        if (km !== null && km > reglages.rayon) continue;
        o.aAnnoncer = true;
        if (inserer(carnet, o).nouvelle) ligne.nouvelles++;
      }
    }
  } catch (e) {
    ligne.erreur = direErreur(e);
    ligne.fermee = e instanceof ApiFermee; // à demander une fois pour toutes, inutile de le rappeler à chaque passage
  }
  await carnet.enregistrer();
  return ligne;
}

/** Les alertes débordent souvent de la zone : ville trop loin ou à l'étranger. Télétravail et lieu vague sont gardés. */
async function horsZone(o, { centre, rayon }) {
  if (lieuVague(o.ville)) return false;
  let lieu;
  try { lieu = await commune(o.ville, centre); } catch { return false; } // service en panne : on ne juge pas
  if (!lieu) return true;
  Object.assign(o, lieu);
  return distanceKm(centre, o) > rayon;
}

/** Range les offres des mails déposés. Un mail reste en attente tant qu'il n'a pas été lu en entier. */
async function parcourirMails(carnet, reglages, { finAvant, avancer }) {
  const mails = await mailsEnAttente();
  if (!mails.length) return null;
  const ligne = { nom: 'Mails', trouvees: 0, nouvelles: 0, erreur: '', incomplete: false };
  try {
    for (const [i, { id, contenu }] of mails.entries()) {
      if (Date.now() > finAvant) { ligne.incomplete = true; break; }
      await avancer(`Lecture des mails : ${i + 1} sur ${mails.length}`);
      if (i && !contenu.offres && iaPrete(reglages) && reglages.iaFournisseur !== 'ollama') await pause(PAUSE_IA);
      const offres = await offresDuMail(reglages, contenu, finAvant);
      await carnet.recharger();
      ligne.trouvees += offres.length;
      const connues = new Map(carnet.offres.flatMap((o) => o.publications.map((p) => [p.cle, o])));
      for (const { ia, horsCible, ...brute } of offres) {
        const [p] = brute.publications;
        if (connues.has(p.cle)) continue;
        const o = preparer(brute);
        o.motif = horsCible ? 'Métier hors cible' : await horsZone(o, reglages) ? 'Hors zone' : '';
        if (o.motif) o.statut = 'ecartee';
        else await situer(o, reglages.centre);
        o.ia = ia; // déjà triée par l'IA à la lecture du mail
        o.aAnnoncer = o.statut === 'active';
        const r = inserer(carnet, o);
        if (r.nouvelle && o.statut === 'active') ligne.nouvelles++;
        connues.set(p.cle, r.offre);
      }
      await carnet.enregistrer();
      await oublierMail(id);
    }
  } catch (e) {
    ligne.erreur = direErreur(e);
    if (!(e instanceof QuotaAtteint)) console.error('Mails :', e.message);
  }
  await noterLecture({ nouvelles: ligne.nouvelles, erreur: ligne.erreur });
  return ligne;
}

/** Une notification pour toutes les nouvelles. Celles que l'IA n'a pas encore triées attendent la suite. */
async function annoncer(carnet, reglages, bilan) {
  const triees = !iaPrete(reglages) || bilan.erreurIA;
  const nouvelles = carnet.offres.filter((o) => o.aAnnoncer && (triees || o.ia));
  for (const o of nouvelles) o.aAnnoncer = false;
  await carnet.enregistrer();
  const aDire = nouvelles.filter((o) => o.statut === 'active' && !o.lu);
  if (aDire.length) await envoyer(composer(aDire, carnet.offres.filter((o) => o.statut === 'active' && !o.lu).length));
}

/** Renvoie false si un passage est déjà en cours. */
export async function collecter() {
  const verrou = await prendreVerrou();
  if (!verrou) return false;
  const finAvant = Date.now() + DUREE_MAX;
  const { avancer } = verrou;
  try {
    const reglages = await lireReglages();
    const avant = await lireValeur('passage');
    // Une suite reprend là où le passage interrompu s'est arrêté, sans tout redemander aux sources.
    const suiteIA = avant?.reste === 'ia' && Date.now() - Date.parse(avant.date) < 3600e3;
    const bilan = { sources: suiteIA ? avant.sources : [], nouvelles: suiteIA ? avant.nouvelles : 0, erreurIA: '', reste: '' };
    const carnet = await Carnet.charger();
    if (!suiteIA) {
      const mails = await parcourirMails(carnet, reglages, { finAvant, avancer });
      if (mails) {
        bilan.sources.push(mails);
        bilan.nouvelles += mails.nouvelles;
      }
      if (societesPretes(reglages.cles)) await avancer('Recherche sur La Bonne Boite');
      await actualiserSocietes(reglages);
      for (const source of SOURCES.filter((s) => s.prete(reglages.cles))) {
        const ligne = await parcourir(source, carnet, reglages, { finAvant, avancer });
        bilan.sources.push(ligne);
        bilan.nouvelles += ligne.nouvelles;
      }
    }
    if (bilan.sources.some((s) => s.incomplete)) {
      bilan.reste = 'sources';
    } else {
      try {
        if (!await passerIA(carnet, reglages, { finAvant, avancer })) bilan.reste = 'ia';
      } catch (e) {
        bilan.erreurIA = e.message;
        if (!(e instanceof QuotaAtteint)) console.error('IA :', e.message);
        await carnet.enregistrer();
      }
    }
    await annoncer(carnet, reglages, bilan).catch((e) => console.error('Notification :', e.message));
    // Sans source configurée, rien n'a été cherché : le passage ne compte pas.
    if (bilan.sources.length) await ecrireValeur('passage', { date: new Date().toISOString(), ...bilan, ia: iaUtilisees(reglages) });
  } finally {
    await verrou.rendre();
  }
  return true;
}

/** Fait relire une annonce par l'IA tout de suite. Un échec n'est pas grave : elle sera relue au prochain passage. */
export async function relire(carnet, id) {
  await carnet.enregistrer();
  if ((await lireEtat()).enCours) return;
  try {
    await passerIA(carnet, await lireReglages(), { ids: [id], finAvant: Date.now() + 60000 });
  } catch (e) {
    console.error('IA :', e.message);
  }
  await carnet.enregistrer();
}

const LUS_DU_TEXTE = ['contrat', 'experience', 'salaire', 'contact', 'front', 'back', 'outils'];

/** Enregistre le texte collé ou corrigé à la main et, sur demande, refait la lecture. Les champs corrigés à la main ne bougent pas. */
export async function changerTexte(carnet, o, { texte, cle, lire }) {
  const p = o.publications.find((x) => x.cle === cle) ?? o.publications.find((x) => x.partiel) ?? o.publications[0];
  const { texte: ancien, partiel } = p;
  for (const x of o.publications) {
    x.corrige = false;
    if (x === p || (ancien && x.texte === ancien)) Object.assign(x, { texte, partiel: false });
  }
  p.corrige = true;
  o.manuelle = true; // choisie à la main : l'IA ne l'écarte plus
  if (!lire) return carnet.enregistrer();

  // On repart des valeurs d'avant la première lecture : ce qui a été retiré du texte disparaît aussi de la fiche.
  const libres = LUS_DU_TEXTE.filter((c) => !o.modifies.includes(c));
  const venuDuTexte = (v) => ancien && !partiel && (Array.isArray(v) || ancien.includes(v));
  o.avantTexte ??= Object.fromEntries(LUS_DU_TEXTE.map((c) => [c, venuDuTexte(o[c]) ? (Array.isArray(o[c]) ? [] : '') : o[c]]));
  for (const c of libres) o[c] = o.avantTexte[c];
  const s = trouverStack(`${o.titre}\n${texte}`);
  for (const c of ['front', 'back', 'outils']) o[c] = [...new Set([...o[c], ...s[c]])];
  if (libres.includes('contact')) o.contact ||= trouverContact(texte);
  if (libres.includes('contrat')) o.contrat ||= trouverContrat(o.titre, texte);
  if (libres.includes('experience')) o.experience ||= trouverExperience(texte);
  o.ia = false;
  await relire(carnet, o.id);
}

/** Annonce envoyée depuis le navigateur (favori) ou collée à la main. */
export async function ajouter({ url, site, titre, entreprise, lieu, contrat, texte, date }) {
  const carnet = await Carnet.charger();
  const cle = `web:${url || randomUUID()}`;
  const deja = carnet.offres.find((o) => url && o.publications.some((p) => p.cle === cle));
  if (deja) return { offre: deja, nouvelle: false, supprimee: deja.statut === 'supprimee' };
  const o = preparer({ titre, entreprise, ville: lieu, contratIndice: contrat, publications: [{ cle, site: site || 'Ajout manuel', url, texte, date }] });
  if (contrat) o.contrat = trouverContrat('', '', contrat) || o.contrat;
  o.manuelle = true;
  await situer(o, (await lireReglages()).centre);
  const r = inserer(carnet, o);
  await relire(carnet, r.offre.id);
  return { offre: r.offre, nouvelle: r.nouvelle, supprimee: r.offre.statut === 'supprimee' };
}

/** Interroge une fois chaque service, pour dire lesquels répondent vraiment. */
export async function tester() {
  const reglages = await lireReglages();
  const { cles, centre, rayon } = reglages;
  const essais = [
    ...SOURCES.map((s) => [s.nom, s.prete(cles), async () => {
      const n = (await s.chercher({ cles, centre, rayon, mots: ['développeur'] })).length;
      return `${n} annonce${n > 1 ? 's' : ''} trouvée${n > 1 ? 's' : ''}`;
    }]),
    ['La Bonne Boite', societesPretes(cles), async () => {
      const n = (await labonneboite.chercher({ cles, centre, rayon }, { metiers: ['M1855'], pages: 1 })).length;
      return `${n} société${n > 1 ? 's' : ''} trouvée${n > 1 ? 's' : ''}`;
    }],
    ...essaisIA(reglages),
    ['Adresses et distances', true, async () => ((await geocoder(reglages.adresse)) ? 'répond' : 'adresse introuvable')],
    ['Annuaire des entreprises', true, async () => { await adresseEntreprise('La Poste', 'Bordeaux'); return 'répond'; }],
  ];
  return Promise.all(essais.map(async ([nom, pret, essai]) => {
    if (!pret) return { nom, etat: 'absent', detail: 'clé à ajouter' };
    try { return { nom, etat: 'ok', detail: await essai() }; } catch (e) { return { nom, etat: 'erreur', detail: direErreur(e) }; }
  }));
}
