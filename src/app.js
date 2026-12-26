// Toutes les adresses /api, communes à l'ordinateur et à la version en ligne.
import * as acces from './acces.js';
import { Carnet, ecrireReglages, lireReglages, lireValeur, listerOffres } from './base.js';
import { ajouter, collecter, lireEtat, preparer, relire, sourcesPretes, tester } from './collecte.js';
import { ETATS, listerSocietes, marquerSociete } from './societes.js';
import { CONTRATS, trouverContact, trouverContrat, trouverExperience, trouverStack } from './extraction.js';
import { distanceKm, geocoder } from './geo.js';
import { iaPrete } from './ia.js';
import { deposerMails, etatMails, jetonMails, jetonMailsJuste, mailsInconnus } from './mails.js';
import { abonner, clePublique, desabonner, envoyer as notifier, toutDesabonner } from './notifications.js';
import { enTexte } from './texte.js';

const enLigne = Boolean(process.env.VERCEL);

class Refus extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const lienSur = (u) => (/^https?:\/\//i.test(u ?? '') ? String(u).slice(0, 2000) : '');
const court = (v, n = 200) => enTexte(v).replace(/\s+/g, ' ').slice(0, n);

function resumer(o, reglages) {
  const km = distanceKm(reglages.centre, o);
  return {
    ...o,
    pasDoublonDe: undefined,
    doutes: undefined,
    aAnnoncer: undefined,
    km: km === null ? null : Math.round(km * 10) / 10,
    publications: o.publications.map((p) => ({ cle: p.cle, site: p.site, url: lienSur(p.url), date: p.date, partiel: Boolean(p.partiel) })),
  };
}

function reglagesVisibles(reglages) {
  // Les clés ne repartent jamais vers la page : seulement « renseignée » ou non.
  const cles = Object.fromEntries(Object.entries(reglages.cles).map(([k, v]) => [k, Boolean(v)]));
  return { ...reglages, cles };
}

async function ouvrirOffre(id) {
  const carnet = await Carnet.charger(id);
  if (!carnet.offres.length) throw new Refus(404, 'Annonce introuvable');
  return [carnet, carnet.offres[0]];
}

const CHAMPS = { titre: 200, entreprise: 200, adresse: 300, experience: 60, salaire: 80, contact: 300, note: 5000 };

async function modifier(id, corps) {
  const [carnet, o] = await ouvrirOffre(id);
  for (const [champ, max] of Object.entries(CHAMPS)) {
    if (typeof corps[champ] !== 'string' || corps[champ].trim() === o[champ]) continue;
    o[champ] = corps[champ].trim().slice(0, max);
    if (champ !== 'note' && !o.modifies.includes(champ)) o.modifies.push(champ);
    if (champ === 'adresse' && o.adresse) {
      const g = await geocoder(o.adresse).catch(() => null);
      if (g) Object.assign(o, { lat: g.lat, lon: g.lon });
    }
  }
  if (CONTRATS.includes(corps.contrat) && corps.contrat !== o.contrat) {
    o.contrat = corps.contrat;
    if (!o.modifies.includes('contrat')) o.modifies.push('contrat');
  }
  if (typeof corps.lu === 'boolean') o.lu = corps.lu;
  if (['active', 'supprimee'].includes(corps.statut)) {
    // Une annonce remise dans le tableau à la main n'en est plus écartée par l'IA.
    if (o.statut === 'ecartee' && corps.statut === 'active') o.manuelle = true;
    o.statut = corps.statut;
  }
  await carnet.enregistrer();
  return o;
}

async function separer(id, cle) {
  const [carnet, o] = await ouvrirOffre(id);
  const i = o.publications.findIndex((p) => p.cle === cle);
  if (i < 0 || o.publications.length < 2) throw new Refus(400, 'Rien à séparer');
  const [p] = o.publications.splice(i, 1);
  const copie = preparer({ titre: o.titre, entreprise: o.entreprise, adresse: o.adresse, ville: o.ville, lat: o.lat, lon: o.lon, contratIndice: o.contrat, publications: [p] });
  copie.pasDoublonDe = [o.id];
  copie.manuelle = o.manuelle;
  carnet.offres.push(copie);
  await carnet.enregistrer();
  return copie;
}

async function changerReglages(c) {
  const reglages = await lireReglages();
  if (typeof c.adresse === 'string' && c.adresse.trim() && c.adresse.trim() !== reglages.adresse) {
    let lieu;
    try { lieu = await geocoder(c.adresse); } catch { throw new Refus(502, "Le service d'adresses ne répond pas, réessaie dans un instant."); }
    if (!lieu) throw new Refus(400, 'Adresse introuvable. Ajoute le code postal et la ville.');
    reglages.adresse = c.adresse.trim();
    reglages.centre = lieu;
  }
  if (Number(c.rayon) >= 1 && Number(c.rayon) <= 200) reglages.rayon = Math.round(Number(c.rayon));
  if (Number(c.intervalleHeures) >= 1 && Number(c.intervalleHeures) <= 168) reglages.intervalleHeures = Number(c.intervalleHeures);
  if (Array.isArray(c.mots)) {
    const mots = [...new Set(c.mots.map((m) => court(m, 60).replace(/,/g, ' ')).filter((m) => m.length > 1))].slice(0, 15);
    if (mots.length) reglages.mots = mots;
  }
  if (['gemini', 'ollama'].includes(c.iaFournisseur)) reglages.iaFournisseur = c.iaFournisseur;
  for (const k of ['iaModeleGemini', 'iaModeleClaude', 'iaModeleOpenai', 'iaModeleOllama']) if (typeof c[k] === 'string' && c[k].trim()) reglages[k] = c[k].trim().slice(0, 80);
  if (Array.isArray(c.liens)) {
    reglages.liens = c.liens.slice(0, 40).map((l) => ({ nom: court(l?.nom, 60), url: lienSur(l?.url) })).filter((l) => l.nom && l.url);
  }
  if (Array.isArray(c.liensRetires)) reglages.liensRetires = c.liensRetires.slice(0, 20).map((n) => court(n, 60));
  for (const k of Object.keys(reglages.cles)) if (typeof c.cles?.[k] === 'string') reglages.cles[k] = c.cles[k].replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, '').slice(0, 500);
  await ecrireReglages(reglages);
  return reglagesVisibles(reglages);
}

async function csv() {
  const reglages = await lireReglages();
  const cellule = (v) => {
    let t = String(v ?? '').replace(/\s+/g, ' ').trim();
    if (/^[=+\-@]/.test(t)) t = `'${t}`; // évite qu'un tableur exécute le contenu comme une formule
    return `"${t.replace(/"/g, '""')}"`;
  };
  const lignes = (await listerOffres()).filter((o) => o.statut === 'active').map((o) => resumer(o, reglages)).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9))
    .map((o) => [o.entreprise, o.adresse || o.ville, o.titre, o.contrat, o.front.join(', '), o.back.join(', '), o.outils.join(', '), o.experience, o.salaire, o.contact, [...new Set(o.publications.map((p) => p.site))].join(', '), String(o.km ?? '').replace('.', ','), o.publieeLe.slice(0, 10), o.publications.find((p) => p.url)?.url, o.note, o.secteur, o.effectif]);
  const entete = ['Société', 'Adresse', 'Poste', 'Contrat', 'Frontend', 'Backend', 'Autres outils', 'Expérience', 'Salaire', 'Contact', 'Sites', 'Distance (km)', 'Publiée le', 'Lien', 'Note', 'Secteur', 'Taille'];
  return `\ufeff${[entete, ...lignes].map((l) => l.map(cellule).join(';')).join('\r\n')}`;
}

async function corpsJson(req) {
  let brut;
  try { brut = req.body; } catch { throw new Refus(400, 'Contenu illisible'); } // Vercel a déjà lu le corps
  if (brut === undefined) {
    let taille = 0;
    const morceaux = [];
    for await (const m of req) {
      taille += m.length;
      if (taille > 2e6) throw new Refus(413, 'Contenu trop long');
      morceaux.push(m);
    }
    try { brut = JSON.parse(Buffer.concat(morceaux).toString() || '{}'); } catch { throw new Refus(400, 'Contenu illisible'); }
  }
  return brut && typeof brut === 'object' ? brut : {};
}

/* ---------- Connexion ---------- */

const origineDe = (req) => (enLigne && req.headers['x-real-ip']) || req.socket?.remoteAddress || 'inconnue';

function verifierLongueur(mot) {
  if (typeof mot !== 'string' || mot.length < acces.LONGUEUR_MIN || mot.length > 200) throw new Refus(400, `Choisis un mot de passe d'au moins ${acces.LONGUEUR_MIN} caractères.`);
}

async function freiner(req) {
  if (!await acces.essaiPermis(origineDe(req))) throw new Refus(429, 'Trop d’essais. Réessaie dans 15 minutes.');
}

async function connexion(req, res) {
  if (req.method === 'GET') return { connecte: await acces.connecte(req), aCreer: !await acces.motDePasseExiste(), code: acces.codeRequis() };
  if (req.method === 'DELETE') {
    await acces.fermerSession(req);
    res.setHeader('Set-Cookie', acces.cookie(''));
    return { ok: true };
  }
  const c = await corpsJson(req);
  await freiner(req);
  if (req.method === 'PUT') {
    if (!acces.codeValide(c.code)) throw new Refus(403, "Code d'installation incorrect.");
    verifierLongueur(c.motDePasse);
    if (!await acces.choisirMotDePasse(c.motDePasse, true)) throw new Refus(409, 'Un mot de passe existe déjà.');
  } else if (typeof c.motDePasse !== 'string' || c.motDePasse.length > 200 || !await acces.motDePasseJuste(c.motDePasse)) {
    throw new Refus(401, 'Mot de passe incorrect.');
  }
  res.setHeader('Set-Cookie', acces.cookie(await acces.ouvrirSession(origineDe(req))));
  return { ok: true };
}

async function changerMotDePasse(req, res) {
  const c = await corpsJson(req);
  verifierLongueur(c.nouveau);
  await freiner(req);
  if (!await acces.motDePasseJuste(String(c.actuel ?? '').slice(0, 200))) throw new Refus(400, 'Le mot de passe actuel est incorrect.');
  await acces.choisirMotDePasse(c.nouveau, false);
  await toutDesabonner(); // l'appareil utilisé se réabonne tout seul
  res.setHeader('Set-Cookie', acces.cookie(await acces.ouvrirSession(origineDe(req))));
  return { ok: true };
}

/* ---------- Adresses ---------- */

/** Il y a de quoi faire : une source avec sa clé, ou des mails à lire. */
const aChercher = async () => sourcesPretes(await lireReglages()).some((s) => s.prete) || (await etatMails()).attente > 0;

async function api(req, res, chemin) {
  const [nom, id, action] = chemin.split('/');
  const vue = async (o) => resumer(o, await lireReglages());
  switch (`${req.method} ${nom}${id ? '/:id' : ''}${action ? `/${action}` : ''}`) {
    case 'GET etat': {
      const reglages = await lireReglages();
      const [offres, collecte, passage, societes, bilanSocietes] = await Promise.all([listerOffres(), lireEtat(), lireValeur('passage'), listerSocietes(reglages), lireValeur('societes')]);
      return {
        offres: offres.map((o) => resumer(o, reglages)), reglages: reglagesVisibles(reglages), collecte, passage, enLigne,
        societes, bilanSocietes, sources: sourcesPretes(reglages), iaPrete: iaPrete(reglages), enAttenteIA: offres.filter((o) => !o.ia && o.statut === 'active').length,
      };
    }
    case 'GET collecte': return lireEtat();
    case 'GET offres/:id': {
      const [, o] = await ouvrirOffre(id);
      return { ...await vue(o), publications: o.publications.map((p) => ({ ...p, url: lienSur(p.url) })) };
    }
    case 'PATCH offres/:id': return vue(await modifier(id, await corpsJson(req)));
    case 'POST offres/:id/separer': return vue(await separer(id, (await corpsJson(req)).cle));
    case 'POST offres/:id/texte': {
      const [carnet, o] = await ouvrirOffre(id);
      const texte = enTexte((await corpsJson(req)).texte).slice(0, 30000);
      if (texte.length < 40) throw new Refus(400, 'Colle le texte complet de l’annonce.');
      const p = o.publications.find((x) => x.partiel) ?? o.publications[0];
      Object.assign(p, { texte, partiel: false });
      const s = trouverStack(`${o.titre}\n${texte}`);
      for (const c of ['front', 'back', 'outils']) o[c] = [...new Set([...o[c], ...s[c]])];
      o.contact ||= trouverContact(texte);
      o.contrat ||= trouverContrat(o.titre, texte);
      o.experience ||= trouverExperience(texte);
      o.ia = false;
      o.manuelle = true; // choisie à la main : l'IA ne l'écarte plus
      await relire(carnet, o.id);
      return vue(o);
    }
    case 'POST offres': {
      const c = await corpsJson(req);
      const titre = court(c.titre);
      if (!titre) throw new Refus(400, "Indique l'intitulé du poste.");
      const date = Number.isNaN(Date.parse(c.date)) ? '' : new Date(c.date).toISOString();
      const r = await ajouter({ url: lienSur(c.url), site: court(c.site, 60), titre, entreprise: court(c.entreprise), lieu: court(c.lieu), contrat: court(c.contrat, 60), texte: enTexte(c.texte).slice(0, 30000), date });
      return { ...r, offre: await vue(r.offre) };
    }
    case 'PATCH societes/:id': {
      const { etat } = await corpsJson(req);
      if (!ETATS.includes(etat)) throw new Refus(400, 'Choix inconnu');
      const s = await marquerSociete(id, etat);
      if (!s) throw new Refus(404, 'Société introuvable');
      return s;
    }
    case 'POST collecte':
      if (!await aChercher()) throw new Refus(400, 'Ajoute au moins une source dans les réglages.');
      // La réponse part à la fin du passage ; la page n'attend pas, elle suit l'avancement.
      return { lancee: await collecter() };
    case 'POST reglages': return changerReglages(await corpsJson(req));
    case 'GET mails': return { jeton: await jetonMails(), ...await etatMails(), bilan: await lireValeur('mails') };
    case 'POST tester': return tester();
    case 'GET abonnement': return { cle: await clePublique() };
    case 'POST abonnement':
      if (!await abonner(await corpsJson(req))) throw new Refus(400, 'Abonnement illisible');
      return { ok: true };
    case 'DELETE abonnement':
      await desabonner((await corpsJson(req)).endpoint);
      return { ok: true };
    case 'POST essai': {
      const { endpoint } = await corpsJson(req);
      if (!await notifier({ titre: 'Annabelle Alternance', texte: 'Les notifications marchent sur cet appareil.' }, String(endpoint ?? ''))) throw new Refus(502, "L'essai n'est pas parti. Désactive puis réactive les notifications.");
      return { ok: true };
    }
    case 'POST motdepasse': return changerMotDePasse(req, res);
    default: throw new Refus(404, 'Adresse inconnue');
  }
}

function cheminDe(req) {
  const url = new URL(req.url, 'http://local');
  const direct = url.pathname.replace(/^\/api\/?/, '');
  return direct && direct !== 'index' ? direct : (url.searchParams.get('chemin') ?? '');
}

export async function traiter(req, res) {
  const envoyer = (code, type, corps, plus = {}) => {
    for (const [k, v] of Object.entries({ 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...plus })) res.setHeader(k, v);
    res.statusCode = code;
    res.end(corps);
  };
  try {
    const chemin = cheminDe(req);
    if (chemin === 'cron') {
      if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) throw new Refus(401, 'Accès refusé');
      const pret = await aChercher();
      return envoyer(200, 'application/json', JSON.stringify({ lancee: pret && await collecter() }));
    }
    // Dépôt des mails par le script Gmail. Son jeton ne donne accès à rien d'autre.
    if (chemin === 'depot') {
      if (req.method !== 'POST' || !await jetonMailsJuste(req.headers.authorization)) throw new Refus(401, 'Accès refusé');
      const c = await corpsJson(req);
      if (c.ids) return envoyer(200, 'application/json', JSON.stringify({ inconnus: await mailsInconnus(c.ids) }));
      if (c.fin) return envoyer(200, 'application/json', JSON.stringify({ lancee: await aChercher() && await collecter() }));
      return envoyer(200, 'application/json', JSON.stringify({ recus: await deposerMails(c.mails) }));
    }
    // Un autre site ouvert dans le navigateur ne peut rien déclencher ici.
    if (req.method !== 'GET') {
      let hote;
      try { hote = new URL(req.headers.origin).host; } catch { /* origine absente */ }
      if (hote !== req.headers.host) throw new Refus(403, 'Accès refusé');
    }
    if (chemin === 'session') return envoyer(200, 'application/json', JSON.stringify(await connexion(req, res)));
    if (!await acces.connecte(req)) throw new Refus(401, 'Connecte-toi.');
    if (chemin === 'export.csv') return envoyer(200, 'text/csv', await csv(), { 'Content-Disposition': 'attachment; filename="annonces.csv"' });
    return envoyer(200, 'application/json', JSON.stringify(await api(req, res, chemin)));
  } catch (e) {
    if (!(e instanceof Refus)) console.error(e);
    return envoyer(e instanceof Refus ? e.code : 500, 'application/json', JSON.stringify({ erreur: e instanceof Refus ? e.message : 'Erreur interne. Réessaie dans un instant.' }));
  }
}
