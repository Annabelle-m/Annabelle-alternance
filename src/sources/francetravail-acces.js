// Jeton d'accès aux API de France Travail, commun à « Offres d'emploi » et « La Bonne Boite ».

// Le premier serveur remplace le second en 2026. L'ancien reste en secours.
const SERVEURS = [
  'https://authentification-partenaire.francetravail.io/connexion/oauth2/access_token?realm=%2Fpartenaire',
  'https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire',
];

/** L'application est reconnue, mais elle n'a pas droit à cette API. */
export class ApiFermee extends Error {}

const DROIT = ['invalid_scope', 'unauthorized_client', 'access_denied'];

async function demander(serveur, cles, scope) {
  const r = await fetch(serveur, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cles.francetravailId, client_secret: cles.francetravailSecret, scope }),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok && j.access_token ? { jeton: j.access_token } : { refus: j.error ?? String(r.status) };
}

export async function jeton(cles, scope, siFermee) {
  const refus = [];
  for (const serveur of SERVEURS) {
    const { jeton: acces, refus: motif } = await demander(serveur, cles, scope).catch((e) => ({ refus: e.name === 'TimeoutError' ? 'pas de réponse' : 'site injoignable' }));
    if (acces) return acces;
    // Un droit manquant prouve que les clés sont bonnes : inutile d'interroger l'autre serveur.
    if (DROIT.includes(motif)) throw new ApiFermee(siFermee);
    refus.push(motif);
  }
  if (refus.includes('invalid_client')) throw new Error('identifiant client ou clé secrète refusés');
  throw new Error(`connexion refusée (${refus[0]})`);
}
