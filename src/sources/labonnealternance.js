// API « La bonne alternance » (service public) : offres d'apprentissage et de professionnalisation.
import { enTexte } from '../texte.js';

// Études et développement, conseil SI, expertise SI, data.
const ROMES = 'M1805,M1806,M1802,M1405';

export function lireOffre(j) {
  const { identifier: i, workplace: w = {}, offer: o = {}, apply = {}, contract = {} } = j;
  const site = /offres_emploi_lba/.test(i.partner_label) ? 'La bonne alternance' : i.partner_label;
  const texte = enTexte([
    o.description,
    o.desired_skills?.length && `Qualités attendues : ${o.desired_skills.join(', ')}`,
    o.target_diploma?.label && `Diplôme visé : ${o.target_diploma.label}`,
    w.description && `L'entreprise : ${w.description}`,
  ].filter(Boolean).join('\n\n'));
  const [lon, lat] = w.location?.geopoint?.coordinates ?? [];
  const adresse = w.location?.address ?? '';
  // Les offres France Travail passent aussi par ici : même clé que l'API directe, donc pas de doublon.
  const cle = site === 'France Travail' ? `ft:${i.partner_job_id}` : `lba:${i.partner_label}:${i.partner_job_id || i.id}`;
  return {
    titre: o.title ?? '',
    entreprise: w.name || w.brand || w.legal_name || '',
    adresse,
    ville: adresse.match(/\b\d{5} +([^,\d]+)/)?.[1].trim() ?? '',
    lat,
    lon,
    contratIndice: 'alternance',
    experience: '',
    contact: apply.phone ?? '',
    publications: [{ cle, site, url: apply.url ?? '', texte: contract.duration ? `${texte}\n\nDurée : ${contract.duration} mois` : texte, date: o.publication?.creation ?? '' }],
  };
}

export async function chercher({ cles, centre, rayon }) {
  const q = new URLSearchParams({ romes: ROMES, latitude: centre.lat, longitude: centre.lon, radius: String(Math.min(rayon, 200)) });
  const r = await fetch(`https://api.apprentissage.beta.gouv.fr/api/job/v1/search?${q}`, {
    headers: { Authorization: `Bearer ${cles.labonnealternance}` },
    signal: AbortSignal.timeout(40000),
  });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'jeton refusé' : `recherche refusée (${r.status})`);
  return ((await r.json()).jobs ?? []).filter((j) => (j.offer?.status ?? 'Active') === 'Active').map(lireOffre);
}
