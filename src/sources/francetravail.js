// API « Offres d'emploi v2 » de France Travail : ses offres et celles de ses sites partenaires.
import { enTexte } from '../texte.js';

const JETON = 'https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire';
const RECHERCHE = 'https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search';
const PAGE = 150;
const PAGES_MAX = 4;

async function jeton(cles, scope = 'api_offresdemploiv2 o2dsoffre') {
  const { francetravailId, francetravailSecret } = cles;
  const r = await fetch(JETON, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: francetravailId,
      client_secret: francetravailSecret,
      scope,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.access_token) return j.access_token;
  if (j.error === 'invalid_scope' && scope.includes(' ')) return jeton(cles, 'api_offresdemploiv2');
  if (j.error === 'invalid_client') throw new Error('identifiant client ou clé secrète refusés');
  if (['invalid_scope', 'unauthorized_client', 'access_denied'].includes(j.error)) throw new Error("clés reconnues, mais l'API « Offres d'emploi » n'est pas activée sur ton application francetravail.io");
  throw new Error(`connexion refusée (${j.error ?? r.status})`);
}

export function lireOffre(o) {
  const url = o.origineOffre?.urlOrigine || `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`;
  const texte = enTexte([
    o.description,
    o.competences?.length && `Compétences : ${o.competences.map((c) => c.libelle).join(', ')}`,
    o.salaire?.libelle && `Salaire : ${o.salaire.libelle}`,
  ].filter(Boolean).join('\n\n'));
  const date = o.dateCreation ?? '';
  const publications = [{ cle: `ft:${o.id}`, site: 'France Travail', url, texte, date }];
  for (const p of o.origineOffre?.partenaires ?? []) {
    if (p.nom) publications.push({ cle: `ft:${o.id}:${p.nom}`, site: p.nom, url: p.url || url, texte, date });
  }
  const c = o.contact ?? {};
  const mail = [c.courriel, c.coordonnees1, c.coordonnees2, c.coordonnees3].join(' ').match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
  const alternance = o.alternance || ['E2', 'FS'].includes(o.natureContrat) ? 'alternance' : '';
  return {
    titre: o.intitule ?? '',
    entreprise: o.entreprise?.nom ?? '',
    ville: (o.lieuTravail?.libelle ?? '').replace(/^\d\w{1,2} - /, ''),
    lat: o.lieuTravail?.latitude,
    lon: o.lieuTravail?.longitude,
    contratIndice: alternance || `${o.typeContrat ?? ''} ${o.typeContratLibelle ?? ''}`,
    experience: o.experienceExige === 'D' ? 'Débutant accepté' : (o.experienceLibelle ?? ''),
    contact: [c.nom, mail, c.telephone].filter(Boolean).join(' · '),
    publications,
  };
}

export async function chercher({ cles, mots, centre, rayon }) {
  const acces = await jeton(cles);
  const vues = new Map();
  for (const mot of mots) {
    for (let page = 0; page < PAGES_MAX; page++) {
      const debut = page * PAGE;
      const q = new URLSearchParams({ motsCles: mot, commune: centre.commune, distance: String(rayon), sort: '1', range: `${debut}-${debut + PAGE - 1}` });
      const r = await fetch(`${RECHERCHE}?${q}`, { headers: { Authorization: `Bearer ${acces}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      if (r.status === 204) break;
      if (r.status === 401 || r.status === 403) throw new Error("accès refusé à l'API « Offres d'emploi »");
      if (!r.ok) throw new Error(`recherche refusée (${r.status})`);
      const lot = (await r.json()).resultats ?? [];
      for (const o of lot) vues.set(o.id, o);
      if (lot.length < PAGE) break;
      await new Promise((ok) => setTimeout(ok, 150));
    }
  }
  return [...vues.values()].map(lireOffre);
}
