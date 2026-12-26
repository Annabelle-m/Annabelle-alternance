// Base Postgres. DATABASE_URL désigne une base en ligne ; sans elle, une base Postgres
// embarquée (PGlite) est créée dans le dossier data/ de cet ordinateur.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TABLES = `
  create table if not exists offres (
    id uuid primary key,
    donnees jsonb not null,
    textes jsonb not null default '{}'
  );
  create table if not exists valeurs (cle text primary key, valeur jsonb not null);
  create table if not exists societes (siret text primary key, donnees jsonb not null, etat text not null default '');
  create table if not exists mails (id text primary key, contenu jsonb);
  create table if not exists sessions (empreinte text primary key, expire timestamptz not null);
  create table if not exists abonnements (adresse text primary key, cles jsonb not null);
  create table if not exists tentatives (origine text primary key, nombre int not null, debut timestamptz not null);
`;

let base;

async function ouvrir() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 15000 });
    pool.on('error', (e) => console.error('Base :', e.message));
    await pool.query(TABLES);
    return pool;
  }
  if (process.env.VERCEL) throw new Error('DATABASE_URL manque');
  const { PGlite } = await import('@electric-sql/pglite');
  const dossier = process.env.DOSSIER_DONNEES ?? fileURLToPath(new URL('../data/base', import.meta.url));
  if (!dossier.startsWith('memory:')) mkdirSync(dossier, { recursive: true, mode: 0o700 });
  const lite = await PGlite.create(dossier);
  await lite.exec(TABLES);
  return lite;
}

export async function requete(sql, valeurs = []) {
  base ??= ouvrir().catch((e) => { base = undefined; throw e; });
  return (await (await base).query(sql, valeurs)).rows;
}

/** JSON accepté par Postgres : ni caractère nul, ni demi-caractère laissé par une coupe. */
export const enJson = (v) => JSON.stringify(v, (_, x) => (typeof x === 'string' ? x.replaceAll('\0', '').toWellFormed() : x));

export async function lireValeur(cle, defaut = null) {
  const [l] = await requete('select valeur from valeurs where cle = $1', [cle]);
  return l ? l.valeur : defaut;
}

export const ecrireValeur = (cle, valeur) => requete('insert into valeurs values ($1, $2::jsonb) on conflict (cle) do update set valeur = excluded.valeur', [cle, enJson(valeur)]);

/* ---------- Réglages ---------- */

const REGLAGES = {
  adresse: 'Le Haillan 33185',
  centre: { libelle: 'Le Haillan', ville: 'Le Haillan', commune: '33200', codePostal: '33185', lat: 44.86943, lon: -0.690404 },
  rayon: 60,
  mots: ['développeur full stack', 'développeur web', 'développeur', 'intelligence artificielle', 'ingénieur IA', 'Product builder IA'],
  intervalleHeures: 6,
  iaFournisseur: 'gemini',
  iaModeleGemini: 'gemini-3.5-flash-lite',
  iaModeleClaude: 'claude-haiku-5-5',
  iaModeleOpenai: 'gpt-6-luna',
  iaModeleOllama: 'mistral',
  liens: [], // sites ajoutés à la main dans les réglages
  liensRetires: [], // sites proposés d'office, puis retirés
};
const CLES = {
  francetravailId: '', francetravailSecret: '', labonnealternance: '', adzunaId: '', adzunaCle: '', gemini: '',
  geminiPerso: '', openai: '', claude: '', // clés personnelles, en relais de Gemini gratuit
};

export async function lireReglages() {
  const r = await lireValeur('reglages', {});
  return { ...REGLAGES, ...r, cles: { ...CLES, ...r.cles } };
}
export const ecrireReglages = (r) => ecrireValeur('reglages', r);

/* ---------- Annonces ---------- */

const assembler = (l) => ({ ...l.donnees, id: l.id, publications: l.donnees.publications.map((p) => ({ ...p, texte: l.textes?.[p.cle] ?? '' })) });

function decouper(o) {
  const { id, publications, ...donnees } = o;
  return {
    donnees: { ...donnees, publications: publications.map(({ texte, ...p }) => p) },
    textes: Object.fromEntries(publications.map((p) => [p.cle, p.texte])),
  };
}

/** Toutes les annonces sans leur texte, pour l'affichage. */
export const listerOffres = async () => (await requete('select id, donnees from offres')).map(assembler);

/**
 * Annonces en mémoire le temps d'un traitement. À l'enregistrement, seuls les champs modifiés
 * sont écrits : une annonce supprimée ou lue pendant une recherche ne revient pas en arrière.
 */
export class Carnet {
  #photo = new Map();
  #retirees = [];
  offres = [];

  static async charger(id) {
    const c = new Carnet();
    await c.recharger(id);
    return c;
  }

  async recharger(id) {
    const lignes = id === undefined
      ? await requete('select id, donnees, textes from offres order by donnees->>\'ajouteeLe\', id')
      : await requete('select id, donnees, textes from offres where id::text = $1', [id]);
    this.offres = lignes.map(assembler);
    this.#photo.clear();
    for (const o of this.offres) this.#memoriser(o);
  }

  #memoriser(o) {
    const { donnees, textes } = decouper(o);
    this.#photo.set(o.id, { champs: new Map(Object.entries(donnees).map(([k, v]) => [k, enJson(v)])), textes });
  }

  retirer(o, garde) {
    this.offres.splice(this.offres.indexOf(o), 1);
    if (this.#photo.has(o.id)) this.#retirees.push([o.id, garde]);
  }

  async enregistrer() {
    const nouvelles = [];
    for (const o of this.offres) {
      const { donnees, textes } = decouper(o);
      const avant = this.#photo.get(o.id);
      if (!avant) {
        nouvelles.push({ id: o.id, donnees, textes });
      } else {
        const champs = Object.fromEntries(Object.entries(donnees).filter(([k, v]) => v !== undefined && enJson(v) !== avant.champs.get(k)));
        const ajouts = Object.fromEntries(Object.entries(textes).filter(([k, v]) => v !== avant.textes[k]));
        if (!Object.keys(champs).length && !Object.keys(ajouts).length) continue;
        await requete('update offres set donnees = donnees || $2::jsonb, textes = textes || $3::jsonb where id = $1', [o.id, enJson(champs), enJson(ajouts)]);
      }
      this.#memoriser(o);
    }
    if (nouvelles.length) {
      await requete(`insert into offres (id, donnees, textes)
        select (x->>'id')::uuid, x->'donnees', x->'textes' from jsonb_array_elements($1::jsonb) x`, [enJson(nouvelles)]);
    }
    for (const [id, garde] of this.#retirees.splice(0)) {
      const [l] = await requete("delete from offres where id = $1 returning donnees->>'statut' as statut", [id]);
      // Supprimée à la main entre-temps : la ligne qui la remplace doit l'être aussi.
      if (l?.statut === 'supprimee' && garde.statut !== 'supprimee') {
        garde.statut = 'supprimee';
        await requete(`update offres set donnees = donnees || '{"statut":"supprimee"}' where id = $1`, [garde.id]);
      }
    }
  }
}
