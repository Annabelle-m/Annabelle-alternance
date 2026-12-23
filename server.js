// Version sur l'ordinateur : mêmes pages et même API qu'en ligne, sans rien exposer sur le réseau.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { traiter } from './src/app.js';
import { lireReglages, lireValeur } from './src/base.js';
import { collecter, sourcesPretes } from './src/collecte.js';

const PORT = Number(process.env.PORT) || 3333;
const ADRESSE = `http://localhost:${PORT}`;
const PUBLIC = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const ENTETES = Object.fromEntries(JSON.parse(await readFile(new URL('./vercel.json', import.meta.url), 'utf8')).headers[0].headers.map((h) => [h.key, h.value]));

const serveur = createServer(async (req, res) => {
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  try {
    const { pathname } = new URL(req.url, ADRESSE);
    if (pathname.startsWith('/api/')) return await traiter(req, res);
    const fichier = normalize(join(PUBLIC, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
    if (!fichier.startsWith(PUBLIC + sep)) throw new Error('hors du dossier');
    const contenu = await readFile(fichier);
    return res.writeHead(200, { ...ENTETES, 'Content-Type': TYPES[extname(fichier)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(contenu);
  } catch {
    return res.writeHead(404).end('Introuvable');
  }
});

function ouvrirNavigateur() {
  if (process.env.SANS_NAVIGATEUR) return;
  const [cmd, args] = process.platform === 'darwin' ? ['open', [ADRESSE]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', ADRESSE]] : ['xdg-open', [ADRESSE]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function verifierHoraire() {
  try {
    const [reglages, passage] = await Promise.all([lireReglages(), lireValeur('passage')]);
    const age = Date.now() - (Date.parse(passage?.date) || 0);
    if (sourcesPretes(reglages).some((s) => s.prete) && age >= reglages.intervalleHeures * 3600e3) await collecter();
  } catch (e) {
    console.error(e);
  }
}

serveur.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Le port ${PORT} est déjà utilisé, sans doute par l'application elle-même : ${ADRESSE}`);
  ouvrirNavigateur();
});
serveur.listen(PORT, '127.0.0.1', () => {
  console.log(`Annabelle Alternance : ${ADRESSE}\nLaisse cette fenêtre ouverte pour les recherches automatiques. Ctrl+C pour arrêter.`);
  ouvrirNavigateur();
  verifierHoraire();
  setInterval(verifierHoraire, 60000);
});
