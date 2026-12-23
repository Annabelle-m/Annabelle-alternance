// API « La Bonne Boite v2 » de France Travail : des sociétés qui recrutent souvent dans un métier, sans annonce.
import { ApiFermee, jeton } from './francetravail-acces.js';

const RECHERCHE = 'https://api.francetravail.io/partenaire/labonneboite/v2/recherche';
const METIERS = ['M1855', 'M1861', 'M1805', 'M1889', 'M1811']; // développement web, logiciel, études informatiques, IA, données
const PAGE = 100;
const PAGES_MAX = 2;
const FERMEE = "ajoute l'API « La Bonne Boite » à ton application sur francetravail.io";
const PAUSE = Number(process.env.PAUSE_LBB_MS ?? 1100); // 2 appels par seconde au plus

const nombre = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

export function lireSociete(o) {
  const min = nombre(o.headcount_min);
  const max = nombre(o.headcount_max);
  return {
    siret: String(o.siret ?? ''),
    nom: o.company_name || o.office_name || '',
    ville: [o.postcode, o.city].filter(Boolean).join(' '),
    activite: o.naf_label ?? '',
    effectif: max ? `${min ?? 0} à ${max} salariés` : min ? `${min} salariés et plus` : '',
    fort: Boolean(o.is_high_potential),
    potentiel: nombre(o.hiring_potential) ?? 0,
    lat: nombre(o.location?.lat ?? o.latitude),
    lon: nombre(o.location?.lon ?? o.longitude),
  };
}

export async function chercher({ cles, centre, rayon }, { metiers = METIERS, pages = PAGES_MAX } = {}) {
  const acces = await jeton(cles, 'api_labonneboitev2 search office', FERMEE);
  const vues = new Map();
  for (const rome of metiers) {
    for (let page = 1; page <= pages; page++) {
      const q = new URLSearchParams({ rome, latitude: centre.lat, longitude: centre.lon, distance: String(Math.min(rayon, 199)), page: String(page), page_size: String(PAGE) });
      const r = await fetch(`${RECHERCHE}?${q}`, { headers: { Authorization: `Bearer ${acces}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 401 || r.status === 403) throw new ApiFermee(FERMEE);
      if (!r.ok) throw new Error(`recherche refusée (${r.status})`);
      const lot = (await r.json()).items ?? [];
      for (const s of lot.map(lireSociete)) {
        const deja = vues.get(s.siret);
        if (/^\d{14}$/.test(s.siret) && s.nom && !(deja?.potentiel >= s.potentiel)) vues.set(s.siret, { ...s, fort: s.fort || Boolean(deja?.fort) });
      }
      await new Promise((ok) => setTimeout(ok, PAUSE));
      if (lot.length < PAGE) break;
    }
  }
  return [...vues.values()];
}
