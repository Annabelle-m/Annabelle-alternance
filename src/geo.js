// Adresses et distances, avec les services publics gratuits et sans clé.
import { cleEntreprise, sansAccent } from './texte.js';

const cache = new Map();

async function json(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Réponse ${r.status} de ${new URL(url).host}`);
  return r.json();
}

/** Base Adresse Nationale (IGN). Renvoie null si l'adresse est introuvable. */
export async function geocoder(adresse) {
  const q = String(adresse ?? '').replace(/^\d{2,3} - /, '').trim();
  if (q.length < 3) return null;
  if (cache.has(q)) return cache.get(q);
  const d = await json(`https://data.geopf.fr/geocodage/search?limit=1&q=${encodeURIComponent(q.slice(0, 200))}`);
  const f = d.features?.[0];
  const p = f?.properties ?? {};
  const lieu = f && (p.score ?? 1) >= 0.4
    ? { libelle: p.label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], commune: p.citycode, ville: p.city, codePostal: p.postcode }
    : null;
  cache.set(q, lieu);
  return lieu;
}

const nomCommune = (t) => sansAccent(t).replace(/[^a-z]+/g, ' ').replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').trim();
const LIEU_VAGUE = /^(?:|job|non precise|france(?: entiere| metropolitaine)?|europe|union europeenne|espace economique europeen|remote|hybride|teletravail|a distance|full remote)$/;
export const lieuVague = (lieu) => !/\d/.test(lieu ?? '') && LIEU_VAGUE.test(nomCommune(lieu));

/** Nom de ville à compter dans les stats : « 33 - BORDEAUX » et « Bordeaux Cedex » donnent « Bordeaux ». */
export function villeComptee(lieu) {
  if (/teletravail|remote|a distance/.test(nomCommune(lieu))) return 'Télétravail';
  if (lieuVague(lieu)) return 'Lieu non précisé';
  const nom = String(lieu).replace(/\(.*?\)/g, '').replace(/^[\d\s-]+/, '').split(',')[0].replace(/\s+cedex\b.*$|[\s-]+\d+$/i, '').trim();
  return nom.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/(?<=[\s-])(De|Du|Des|La|Le|Les|En|Sur|Et|D|L)(?=[\s'’-])/g, (m) => m.toLowerCase());
}

/** Commune française portant exactement ce nom ou ce code postal, ou null : « Barcelone » ne doit pas tomber dans le Gers. */
export async function commune(lieu, centre) {
  const brut = String(lieu ?? '').trim();
  if (lieuVague(brut)) return null;
  const dep = brut.match(/\((\d{2,3}|2[AB])\)|[-–]\s*(\d{2,3})$|^(\d{2,3})\s*-/i)?.slice(1).find(Boolean);
  const q = brut.replace(/\(.*?\)/g, '').replace(/\s*[-–]\s*\d{2,3}$|^\d{2,3}\s*-\s*/g, '').replace(/ et (?:sa )?p[ée]riph[ée]rie$/i, '').split(',')[0].trim();
  const code = q.match(/^\d{5}$/)?.[0];
  if (!code && /\d/.test(q)) return geocoder(brut); // une adresse complète
  const cle = `c:${dep ?? ''}:${q}`;
  if (cache.has(cle)) return cache.get(cle);
  const pres = Number.isFinite(centre?.lat) ? `&lat=${centre.lat}&lon=${centre.lon}` : '';
  const d = await json(`https://data.geopf.fr/geocodage/search?index=address&type=municipality&limit=10${pres}&q=${encodeURIComponent(q.slice(0, 100))}`);
  const memes = (d.features ?? []).filter(({ properties: p }) => (code ? p.postcode === code : nomCommune(p.city) === nomCommune(q)));
  const f = memes.find(({ properties: p }) => dep && p.citycode?.startsWith(dep)) ?? memes[0];
  const trouve = f ? { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], ville: f.properties.city } : null;
  cache.set(cle, trouve);
  return trouve;
}

export function distanceKm(a, b) {
  if (![a?.lat, a?.lon, b?.lat, b?.lon].every(Number.isFinite)) return null;
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Codes d'activité les plus courants ici. Les autres prennent le nom de leur grande famille.
const ACTIVITES = { 6201: 'Programmation informatique', 6202: 'Conseil informatique', 6203: 'Gestion d’installations informatiques', 6209: 'Autres activités informatiques', 5829: 'Édition de logiciels', 5821: 'Édition de jeux vidéo', 6311: 'Hébergement et traitement de données', 6312: 'Portails internet', 7022: 'Conseil aux entreprises', 7112: 'Ingénierie', 7219: 'Recherche et développement', 7311: 'Agence de publicité', 7810: 'Recrutement', 7820: 'Intérim' };
const FAMILLES = { A: 'Agriculture', B: 'Industries extractives', C: 'Industrie', D: 'Énergie', E: 'Eau et déchets', F: 'Construction', G: 'Commerce', H: 'Transport et logistique', I: 'Hôtellerie et restauration', J: 'Information et communication', K: 'Banque et assurance', L: 'Immobilier', M: 'Activités scientifiques et techniques', N: 'Services aux entreprises', O: 'Administration publique', P: 'Enseignement', Q: 'Santé et action sociale', R: 'Arts et loisirs', S: 'Autres services' };
const TAILLES = { '00': 'Aucun salarié', '01': '1 ou 2 salariés', '02': '3 à 5 salariés', '03': '6 à 9 salariés', 11: '10 à 19 salariés', 12: '20 à 49 salariés', 21: '50 à 99 salariés', 22: '100 à 199 salariés', 31: '200 à 249 salariés', 32: '250 à 499 salariés', 41: '500 à 999 salariés', 42: '1 000 à 1 999 salariés', 51: '2 000 à 4 999 salariés', 52: '5 000 à 9 999 salariés', 53: '10 000 salariés et plus' };
const secteurDe = (r) => ACTIVITES[String(r.activite_principale ?? '').replace(/\D/g, '').slice(0, 4)] ?? FAMILLES[r.section_activite_principale] ?? '';

/**
 * Cherche la société dans l'annuaire public des entreprises : adresse, secteur et taille.
 * On n'accepte qu'un nom identique. L'adresse doit être dans la ville de l'annonce ; sans ville, la société
 * doit n'avoir qu'un seul établissement. Mieux vaut rien qu'une fausse adresse.
 */
export async function adresseEntreprise(nom, ville) {
  const cle = cleEntreprise(nom);
  const v = sansAccent(ville).replace(/[^a-z]+/g, ' ').replace(/\bst\b/g, 'saint').trim();
  if (cle.length < 3) return null;
  const k = `e:${cle}:${v}`;
  if (cache.has(k)) return cache.get(k);
  const d = await json(`https://recherche-entreprises.api.gouv.fr/search?per_page=5&q=${encodeURIComponent(`${nom} ${ville}`.slice(0, 150))}`);
  const memeVille = (e) => sansAccent(e?.libelle_commune ?? '').replace(/[^a-z]+/g, ' ').replace(/\bst\b/g, 'saint').trim() === v;
  const memeNom = (r) => [r.nom_raison_sociale, r.sigle, r.nom_complet?.replace(/\(.*?\)/g, ''), ...(r.siege?.liste_enseignes ?? [])].some((n) => n && cleEntreprise(n) === cle);
  const candidates = (d.results ?? []).filter(memeNom);
  const unique = candidates.length === 1; // sinon, deux sociétés portent ce nom : impossible de trancher sans la ville
  let trouve = null;
  for (const r of candidates) {
    const ici = (x) => x?.adresse && x.etat_administratif !== 'F' && (v ? memeVille(x) : unique && r.nombre_etablissements_ouverts === 1);
    const e = [r.siege, ...(r.matching_etablissements ?? [])].find(ici);
    const societe = { secteur: secteurDe(r), effectif: TAILLES[r.tranche_effectif_salarie] ?? '' };
    if (e) {
      trouve = { ...societe, adresse: e.adresse, ville: e.libelle_commune ?? '', lat: Number(e.latitude) || null, lon: Number(e.longitude) || null };
      break;
    }
    if (unique) trouve = { ...societe, adresse: '' };
  }
  cache.set(k, trouve);
  return trouve;
}
