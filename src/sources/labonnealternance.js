// API « La bonne alternance » (service public) : offres d'apprentissage et de professionnalisation.
import { enTexte } from '../texte.js';

// Codes métiers utilisés par le moteur de recherche de La bonne alternance (/api/rome). Chaque recherche
// est limitée à 150 offres par origine : trois domaines séparés en ramènent plus qu'un seul.
const DOMAINES = [
  'M1805,M1855,M1825,M1834,M1861,E1210,E1405,M1865,M1877,M1886,M1887', // développement et web
  'M1405,M1811,M1419,M1420,M1421,M1422,M1423,M1424,M1425,M1426,M1851,M1868,M1872,M1873,M1888,M1889,M1890,M1891,M1893,M1894', // données et IA
  'M1802,M1803,M1806,M1810,M1813,M1814,M1815,M1818,M1820,M1821,M1827,M1828,M1832,M1833,M1835,M1836,M1838,M1839,M1840,M1841,M1842,M1844,M1845,M1846,M1848,M1852,M1853,M1858,M1859,M1864,M1870,M1875,M1881', // ingénierie et produit
  '', // tous métiers autour de chez soi : rattrape les offres mal classées, triées ensuite sur l'intitulé
];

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

async function demander(romes, { cles, centre, rayon }) {
  const q = new URLSearchParams({ ...(romes && { romes }), latitude: centre.lat, longitude: centre.lon, radius: String(Math.min(rayon, 200)) });
  const r = await fetch(`https://api.apprentissage.beta.gouv.fr/api/job/v1/search?${q}`, {
    headers: { Authorization: `Bearer ${cles.labonnealternance}` },
    signal: AbortSignal.timeout(40000),
  });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'jeton refusé' : `recherche refusée (${r.status})`);
  return (await r.json()).jobs ?? [];
}

export async function chercher(options) {
  const vues = new Map();
  for (const romes of DOMAINES) {
    for (const j of await demander(romes, options)) {
      if ((j.offer?.status ?? 'Active') !== 'Active') continue;
      const o = lireOffre(j);
      vues.set(o.publications[0].cle, o);
    }
  }
  return [...vues.values()];
}
