// Notifications push : un abonnement par appareil, un seul message par passage.
import webpush from 'web-push';
import { enJson, lireValeur, requete } from './base.js';

// Paire de clés propre à cette installation, créée au premier besoin.
async function lireCles() {
  const connues = await lireValeur('push');
  if (connues) return connues;
  await requete("insert into valeurs values ('push', $1::jsonb) on conflict do nothing", [enJson(webpush.generateVAPIDKeys())]);
  return lireValeur('push');
}

export const clePublique = async () => (await lireCles()).publicKey;

/** Garde l'abonnement d'un appareil. Renvoie false s'il est mal formé. */
export async function abonner(a) {
  const { endpoint, keys } = a ?? {};
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000) return false;
  if (typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string' || keys.p256dh.length + keys.auth.length > 300) return false;
  await requete('insert into abonnements values ($1, $2::jsonb) on conflict (adresse) do update set cles = excluded.cles', [endpoint, enJson({ p256dh: keys.p256dh, auth: keys.auth })]);
  return true;
}

export const desabonner = (adresse) => requete('delete from abonnements where adresse = $1', [String(adresse ?? '')]);
export const toutDesabonner = () => requete('delete from abonnements');

/** Envoie à un appareil, ou à tous. Renvoie le nombre d'envois acceptés. */
export async function envoyer(message, adresse = null) {
  const appareils = await requete('select adresse, cles from abonnements where $1::text is null or adresse = $1', [adresse]);
  if (!appareils.length) return 0;
  const { publicKey, privateKey } = await lireCles();
  const envois = await Promise.all(appareils.map(async ({ adresse: endpoint, cles }) => {
    try {
      const d = webpush.generateRequestDetails({ endpoint, keys: cles }, JSON.stringify(message), {
        TTL: 86400, urgency: 'high', vapidDetails: { subject: 'mailto:contact@example.com', publicKey, privateKey },
      });
      const r = await fetch(endpoint, { method: d.method, headers: d.headers, body: d.body, signal: AbortSignal.timeout(15000) });
      if (r.status === 404 || r.status === 410) await desabonner(endpoint); // application retirée de l'appareil
      else if (!r.ok) console.error('Notification refusée :', r.status);
      return r.ok;
    } catch (e) {
      console.error('Notification :', e.message);
      return false;
    }
  }));
  return envois.filter(Boolean).length;
}

/** Texte de la notification pour les annonces qui viennent d'arriver. */
export function composer(offres, nonLues) {
  const ligne = (o) => [o.titre, o.entreprise].filter(Boolean).join(', ').slice(0, 90);
  const n = offres.length;
  if (n === 1) return { titre: 'Nouvelle annonce', texte: [ligne(offres[0]), offres[0].ville].filter(Boolean).join('\n'), offre: offres[0].id, nonLues };
  return { titre: `${n} nouvelles annonces`, texte: [...offres.slice(0, 3).map(ligne), n > 3 && `et ${n - 3} de plus`].filter(Boolean).join('\n'), nonLues };
}
