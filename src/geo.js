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

export function distanceKm(a, b) {
  if (![a?.lat, a?.lon, b?.lat, b?.lon].every(Number.isFinite)) return null;
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * Cherche l'adresse postale de l'établissement dans l'annuaire public des entreprises.
 * On n'accepte qu'un nom identique situé dans la ville de l'annonce : mieux vaut rien qu'une fausse adresse.
 */
export async function adresseEntreprise(nom, ville) {
  const cle = cleEntreprise(nom);
  const v = sansAccent(ville).replace(/[^a-z]+/g, ' ').replace(/\bst\b/g, 'saint').trim();
  if (cle.length < 3 || !v) return null;
  const k = `e:${cle}:${v}`;
  if (cache.has(k)) return cache.get(k);
  const d = await json(`https://recherche-entreprises.api.gouv.fr/search?per_page=5&q=${encodeURIComponent(`${nom} ${ville}`.slice(0, 150))}`);
  const memeVille = (e) => sansAccent(e?.libelle_commune ?? '').replace(/[^a-z]+/g, ' ').replace(/\bst\b/g, 'saint').trim() === v;
  let trouve = null;
  for (const r of d.results ?? []) {
    const noms = [r.nom_raison_sociale, r.sigle, r.nom_complet?.replace(/\(.*?\)/g, ''), ...(r.siege?.liste_enseignes ?? [])];
    if (!noms.some((n) => n && cleEntreprise(n) === cle)) continue;
    const e = [r.siege, ...(r.matching_etablissements ?? [])].find((x) => memeVille(x) && x.adresse && x.etat_administratif !== 'F');
    if (e) {
      trouve = { adresse: e.adresse, lat: Number(e.latitude) || null, lon: Number(e.longitude) || null };
      break;
    }
  }
  cache.set(k, trouve);
  return trouve;
}
