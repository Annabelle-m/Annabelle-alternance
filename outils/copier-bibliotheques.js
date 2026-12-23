// Copie la carte et les polices là où la page les charge : rien ne vient d'un autre site.
import { copyFileSync, mkdirSync } from 'node:fs';

const vers = new URL('../public/vendor/', import.meta.url);
const FICHIERS = {
  'leaflet/dist/leaflet.js': 'leaflet/leaflet.js',
  'leaflet/dist/leaflet.css': 'leaflet/leaflet.css',
  '@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2': 'polices/figtree.woff2',
  '@fontsource-variable/gabarito/files/gabarito-latin-wght-normal.woff2': 'polices/gabarito.woff2',
};
for (const dossier of ['leaflet', 'polices']) mkdirSync(new URL(dossier, vers), { recursive: true });
for (const [de, a] of Object.entries(FICHIERS)) copyFileSync(new URL(`../node_modules/${de}`, import.meta.url), new URL(a, vers));
