// Mot de passe unique et sessions.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ecrireValeur, lireValeur, requete } from './base.js';

const deriver = promisify(scrypt);
const COUT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const JOURS = 60;
const ESSAIS = 8;
export const LONGUEUR_MIN = 10;

const empreinte = (t) => createHash('sha256').update(t).digest('hex');
const calculer = (mot, sel) => deriver(String(mot).normalize('NFKC'), Buffer.from(sel, 'hex'), 32, COUT);
const egaux = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export const motDePasseExiste = async () => Boolean(await lireValeur('acces'));

/** En ligne, le premier mot de passe demande le code d'installation : sinon le premier visiteur le choisirait. */
export const codeRequis = () => Boolean(process.env.CODE_INSTALLATION || process.env.VERCEL);
export const codeValide = (code) => !codeRequis() || (Boolean(process.env.CODE_INSTALLATION) && egaux(String(code ?? ''), process.env.CODE_INSTALLATION));

/** Avec premier = true, n'écrit que si aucun mot de passe n'existe encore. Renvoie false sinon. */
export async function choisirMotDePasse(mot, premier) {
  const sel = randomBytes(16).toString('hex');
  const valeur = { sel, hache: (await calculer(mot, sel)).toString('hex') };
  if (!premier) {
    await ecrireValeur('acces', valeur);
    await requete('delete from sessions');
    return true;
  }
  return (await requete("insert into valeurs values ('acces', $1::jsonb) on conflict do nothing returning cle", [JSON.stringify(valeur)])).length > 0;
}

export async function motDePasseJuste(mot) {
  const a = await lireValeur('acces');
  return Boolean(a) && timingSafeEqual(await calculer(mot, a.sel), Buffer.from(a.hache, 'hex'));
}

/** Compte l'essai avant de vérifier le mot de passe ; false au-delà de la limite sur 15 minutes. */
export async function essaiPermis(origine) {
  const [l] = await requete(`insert into tentatives values ($1, 1, now())
    on conflict (origine) do update set
      nombre = case when tentatives.debut < now() - interval '15 minutes' then 1 else tentatives.nombre + 1 end,
      debut = case when tentatives.debut < now() - interval '15 minutes' then now() else tentatives.debut end
    returning nombre`, [empreinte(origine)]);
  return l.nombre <= ESSAIS;
}

export async function ouvrirSession(origine) {
  const jeton = randomBytes(32).toString('base64url');
  await requete('delete from sessions where expire < now()');
  await requete("delete from tentatives where origine = $1 or debut < now() - interval '1 day'", [empreinte(origine)]);
  await requete(`insert into sessions values ($1, now() + interval '${JOURS} days')`, [empreinte(jeton)]);
  return jeton;
}

const lireCookie = (req) => /(?:^|;\s*)session=([\w-]{20,})/.exec(req.headers.cookie ?? '')?.[1];

export async function connecte(req) {
  const jeton = lireCookie(req);
  return Boolean(jeton) && (await requete('select 1 from sessions where empreinte = $1 and expire > now()', [empreinte(jeton)])).length > 0;
}

export async function fermerSession(req) {
  const jeton = lireCookie(req);
  if (jeton) await requete('delete from sessions where empreinte = $1', [empreinte(jeton)]);
}

export const cookie = (jeton) => `session=${jeton}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${jeton ? JOURS * 86400 : 0}${process.env.VERCEL ? '; Secure' : ''}`;
