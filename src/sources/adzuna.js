// API Adzuna : agrégateur d'annonces. Ne fournit qu'un extrait du texte.
import { enTexte } from '../texte.js';

export function lireOffre(o) {
  return {
    titre: enTexte(o.title),
    entreprise: o.company?.display_name ?? '',
    ville: (o.location?.display_name ?? '').split(',')[0].trim(),
    lat: o.latitude,
    lon: o.longitude,
    contratIndice: o.contract_type === 'permanent' ? 'CDI' : o.contract_type === 'contract' ? 'CDD' : '',
    experience: '',
    contact: '',
    publications: [{ cle: `adzuna:${o.id}`, site: 'Adzuna', url: o.redirect_url ?? '', texte: enTexte(o.description), date: o.created ?? '', partiel: true }],
  };
}

export async function chercher({ cles, mots, centre, rayon }) {
  const vues = new Map();
  for (const mot of mots) {
    for (let page = 1; page <= 2; page++) {
      const q = new URLSearchParams({ app_id: cles.adzunaId, app_key: cles.adzunaCle, what: mot, where: centre.ville || centre.libelle, distance: String(rayon), results_per_page: '50', sort_by: 'date' });
      const r = await fetch(`https://api.adzuna.com/v1/api/jobs/fr/search/${page}?${q}`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(r.status === 401 ? 'identifiants refusés' : `recherche refusée (${r.status})`);
      const lot = (await r.json()).results ?? [];
      for (const o of lot) vues.set(o.id, o);
      if (lot.length < 50) break;
    }
  }
  return [...vues.values()].map(lireOffre);
}
