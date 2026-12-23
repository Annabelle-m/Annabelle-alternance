// Sociétés à contacter, même sans annonce publiée. Les gestes (contactée, retirée) sont gardés à part des données.
import { ecrireValeur, enJson, lireValeur, requete } from './base.js';
import { distanceKm } from './geo.js';
import { chercher } from './sources/labonneboite.js';

const SEMAINE = 7 * 86400e3; // La Bonne Boite se met à jour une fois par mois
export const ETATS = ['', 'contactee', 'retiree'];

export const societesPretes = (cles) => Boolean(cles.francetravailId && cles.francetravailSecret);

export async function listerSocietes({ centre }) {
  const lignes = await requete('select siret, donnees, etat from societes');
  return lignes.map(({ siret, donnees: { lat, lon, ...d }, etat }) => {
    const km = distanceKm({ lat, lon }, centre);
    return { siret, ...d, etat, km: km === null ? null : Math.round(km * 10) / 10 };
  });
}

export async function marquerSociete(siret, etat) {
  const [l] = await requete('update societes set etat = $2 where siret = $1 returning siret, etat', [siret, etat]);
  return l;
}

/** Relit la liste une fois par semaine, ou quand le lieu change. Une erreur est réessayée au passage suivant. */
export async function actualiserSocietes(reglages) {
  const { cles, centre, rayon } = reglages;
  if (!societesPretes(cles)) return;
  const zone = `${centre.lat},${centre.lon},${rayon}`;
  const avant = await lireValeur('societes');
  if (avant && !avant.erreur && avant.zone === zone && Date.now() - Date.parse(avant.date) < SEMAINE) return;
  try {
    const trouvees = await chercher(reglages);
    await requete(`insert into societes (siret, donnees) select x->>'siret', x - 'siret' from jsonb_array_elements($1::jsonb) x
      on conflict (siret) do update set donnees = excluded.donnees`, [enJson(trouvees)]);
    if (trouvees.length) await requete("delete from societes where etat = '' and not siret = any($1::text[])", [trouvees.map((s) => s.siret)]);
    await ecrireValeur('societes', { date: new Date().toISOString(), zone, erreur: '' });
  } catch (e) {
    await ecrireValeur('societes', { date: new Date().toISOString(), zone, erreur: e.name === 'TimeoutError' ? 'pas de réponse' : e.message === 'fetch failed' ? 'site injoignable' : e.message });
  }
}
