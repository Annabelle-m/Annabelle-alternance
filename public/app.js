const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const PAR_PAGE = 150;

let d = { offres: [], reglages: { cles: {} }, sources: [], collecte: {} };
let vue = 'tableau';
let limite = PAR_PAGE;
let suivi = 0;
let tri = { champ: 'km', sens: 1 };
try { tri = JSON.parse(localStorage.tri) ?? tri; } catch { /* premier passage */ }

async function api(chemin, methode = 'GET', corps) {
  let r;
  try {
    r = await fetch(`/api/${chemin}`, { method: methode, headers: corps ? { 'Content-Type': 'application/json' } : {}, body: corps && JSON.stringify(corps) });
  } catch {
    throw new Error(location.hostname === 'localhost' ? "L'application est arrêtée. Relance « npm start » dans le terminal." : 'Pas de connexion internet.');
  }
  const j = await r.json().catch(() => ({ erreur: 'Le serveur ne répond pas. Réessaie dans un instant.' }));
  if (r.status === 401 && chemin !== 'session') montrerPorte();
  if (!r.ok) throw new Error(j.erreur);
  return j;
}

let minuterie;
function dire(texte, action, faire) {
  const m = $('#message');
  m.innerHTML = `<span>${esc(texte)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) $('button', m).onclick = () => { m.hidden = true; faire(); };
  m.hidden = false;
  clearTimeout(minuterie);
  minuterie = setTimeout(() => { m.hidden = true; }, action ? 9000 : 5000);
}
const essayer = (f) => async (...a) => { try { return await f(...a); } catch (e) { dire(e.message); } };

/** Bouton en travail : bloqué, avec un cercle qui tourne. Renvoie de quoi le remettre en état. */
function occuper(b, texte) {
  const avant = b.textContent;
  b.disabled = true;
  b.setAttribute('aria-busy', 'true');
  if (texte) b.textContent = texte;
  return () => { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = avant; };
}

const sites = (o) => [...new Set(o.publications.map((p) => p.site))];
const debutant = (o) => !o.experience || /d[ée]butant/i.test(o.experience);
const jour = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' }) : '');
const vide = '<span aria-label="non précisé">–</span>';

/* ---------- Mot de passe ---------- */

/** Champ secret avec un œil pour voir ce qu'on tape. */
const secret = (nom, titre, plus) => `<div class="champ secret"><label for="s-${nom}">${titre}</label><input type="password" id="s-${nom}" name="${nom}" spellcheck="false" autocapitalize="off" ${plus}><button type="button" data-oeil aria-label="Afficher" title="Afficher"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="barre" d="M4 4l16 16"/></svg></button></div>`;

document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-oeil]');
  if (!b) return;
  const champ = b.previousElementSibling;
  const montrer = champ.type === 'password';
  champ.type = montrer ? 'text' : 'password';
  b.title = montrer ? 'Masquer' : 'Afficher';
  b.setAttribute('aria-label', b.title);
});

const porte = $('#porte');

async function montrerPorte() {
  for (const x of $$('dialog[open]')) x.close();
  document.body.classList.add('ferme');
  let s;
  try { s = await api('session'); } catch (e) { s = { aCreer: false }; dire(e.message); }
  if (s.connecte) return entrer();
  const code = /^#code=([\w-]+)$/.exec(location.hash)?.[1] ?? '';
  porte.innerHTML = `<img src="logo.svg" alt="" width="88" height="88"><h1>Annabelle Alternance</h1>
    ${s.aCreer ? '<p>Choisis le mot de passe qui protégera ton application.</p>' : ''}
    <input name="utilisateur" value="annonces" autocomplete="username" hidden>
    ${s.aCreer && s.code ? `<label class="champ"><span>Code d'installation</span><input name="code" value="${esc(code)}" autocomplete="off" required></label>` : ''}
    ${secret('motDePasse', `Mot de passe${s.aCreer ? ', 10 caractères au moins' : ''}`, `autocomplete="${s.aCreer ? 'new-password' : 'current-password'}" ${s.aCreer ? 'minlength="10"' : ''} maxlength="200" required`)}
    ${s.aCreer ? secret('encore', 'Le même, encore une fois', 'autocomplete="new-password" required') : ''}
    <p class="erreur" role="alert"></p>
    <button class="fort">${s.aCreer ? 'Créer le mot de passe' : 'Se connecter'}</button>`;
  porte.hidden = false;
  porte.motDePasse.focus();
  porte.onsubmit = async (e) => {
    e.preventDefault();
    const erreur = $('.erreur', porte);
    const b = $('.fort', porte);
    if (porte.encore && porte.encore.value !== porte.motDePasse.value) { erreur.textContent = 'Les deux mots de passe sont différents.'; return; }
    const rendre = occuper(b);
    erreur.textContent = '';
    try {
      await api('session', s.aCreer ? 'PUT' : 'POST', { motDePasse: porte.motDePasse.value, code: porte.code?.value.trim() });
      if (code) history.replaceState(null, '', '/');
      await entrer();
    } catch (x) {
      erreur.textContent = x.message;
    } finally {
      rendre();
    }
  };
}

async function entrer() {
  await charger();
  porte.hidden = true;
  porte.innerHTML = '';
  document.body.classList.remove('ferme');
  aller(vue);
  lireAdresse();
  suivre();
  preparerPush();
}

/* ---------- Données ---------- */

async function charger() {
  d = await api('etat');
  remplirFiltres();
  dessiner();
}

function remplacer(o) {
  const i = d.offres.findIndex((x) => x.id === o.id);
  if (i < 0) d.offres.push(o); else d.offres[i] = o;
}

const modifier = essayer(async (id, corps) => {
  const o = await api(`offres/${id}`, 'PATCH', corps);
  remplacer(o);
  dessiner();
  return o;
});

async function supprimer(id) {
  const o = await modifier(id, { statut: 'supprimee' });
  if (o) dire('Annonce supprimée. Elle ne reviendra pas.', 'Annuler', () => modifier(id, { statut: 'active' }));
}

/* ---------- Filtres et tri ---------- */

const f = $('#filtres');

function options(select, titre, valeurs) {
  const garde = select.value;
  select.innerHTML = `<option value="">${titre}</option>${valeurs.map((v) => `<option>${esc(v)}</option>`).join('')}`;
  select.value = valeurs.includes(garde) ? garde : '';
}

function remplirFiltres() {
  const uniques = (lire) => [...new Set(d.offres.filter((o) => o.statut === 'active').flatMap(lire))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
  options(f.contrat, 'Tous les contrats', ['Alternance', 'Stage', 'CDI', 'CDD', 'Autre']);
  options(f.stack, 'Toutes', uniques((o) => [...o.front, ...o.back, ...o.outils]));
  options(f.ville, 'Toutes', uniques((o) => o.villeComptee));
  options(f.site, 'Tous', uniques(sites));
}

const plat = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function filtrees() {
  const mots = plat(f.texte.value).split(/\s+/).filter(Boolean);
  return d.offres.filter((o) => {
    if (o.statut !== f.statut.value) return false;
    if (f.contrat.value && o.contrat !== f.contrat.value) return false;
    if (f.stack.value && ![...o.front, ...o.back, ...o.outils].includes(f.stack.value)) return false;
    if (f.ville.value && o.villeComptee !== f.ville.value) return false;
    if (f.site.value && !sites(o).includes(f.site.value)) return false;
    if (f.experience.value && (f.experience.value === 'debutant') !== debutant(o)) return false;
    if (f.lecture.value && (f.lecture.value === 'oui') !== o.lu) return false;
    if (f.km.value && (o.km === null || o.km > Number(f.km.value))) return false;
    if (f.contact.checked && !o.contact) return false;
    if (!mots.length) return true;
    const foin = plat([o.titre, o.entreprise, o.adresse, o.ville, o.note, o.contact, ...o.front, ...o.back, ...o.outils].join(' '));
    return mots.every((m) => foin.includes(m));
  });
}

const VALEUR = { lu: (o) => Number(o.lu), entreprise: (o) => o.entreprise, titre: (o) => o.titre, contrat: (o) => o.contrat, experience: (o) => o.experience, km: (o) => o.km, publieeLe: (o) => o.publieeLe };

function triees(liste) {
  const lire = VALEUR[tri.champ] ?? VALEUR.km;
  return liste.sort((a, b) => {
    const x = lire(a);
    const y = lire(b);
    const manqueX = x === null || x === '';
    const manqueY = y === null || y === '';
    if (manqueX || manqueY) return manqueX - manqueY; // les valeurs absentes restent en bas
    return tri.sens * (typeof x === 'string' ? x.localeCompare(y, 'fr') : x - y) || b.publieeLe.localeCompare(a.publieeLe);
  });
}

/* ---------- Affichage ---------- */

function dessiner() {
  // L'onglet Favoris montre toutes les annonces préférées, sans tenir compte des filtres du tableau.
  const liste = triees(vue === 'favoris' ? preferees() : filtrees());
  const nonLues = liste.filter((o) => !o.lu).length;
  $('#compte').textContent = (vue === 'societes' ? titreSocietes() : vue === 'favoris' ? pluriel(liste.length, 'annonce préférée', 'annonces préférées') : TITRES[vue]) ?? `${pluriel(liste.length, 'annonce')}, ${pluriel(nonLues, 'non lue', 'non lues')}`;
  $('#filtres').hidden = Boolean(TITRES[vue]);
  dessinerPastilles();
  const actifs = ['stack', 'ville', 'site', 'experience', 'lecture'].filter((n) => f[n].value).length + f.contact.checked + (f.statut.value !== 'active');
  $('#plus span').textContent = actifs ? `Recherche avancée (${actifs})` : 'Recherche avancée';
  $('#effacer').hidden = !(actifs || f.texte.value || f.contrat.value || f.km.value);
  dessinerEtat();
  if (vue === 'tableau' || vue === 'favoris') dessinerTableau(liste);
  if (vue === 'societes') dessinerSocietes();
  if (vue === 'carte') dessinerCarte(liste);
  if (vue === 'stats') dessinerStats(liste);
}

const TITRES = { societes: 'Sociétés à contacter', favoris: 'Favoris', reglages: 'Réglages' };
const preferees = () => d.offres.filter((o) => o.favori && o.statut !== 'supprimee');
const pluriel = (n, un, plusieurs = `${un}s`) => `${nf.format(n)} ${n > 1 ? plusieurs : un}`;

function dessinerPastilles() {
  const nonLues = d.offres.filter((o) => o.statut === 'active' && !o.lu);
  const nombres = { tableau: nonLues.length, favoris: preferees().filter((o) => !o.lu).length };
  for (const [v, n] of Object.entries(nombres)) {
    const p = $(`[data-vue=${v}] .pastille`);
    p.hidden = !n;
    p.textContent = n > 99 ? '99+' : n;
    p.setAttribute('aria-label', pluriel(n, 'non lue', 'non lues'));
  }
  if (nombres.tableau) navigator.setAppBadge?.(nombres.tableau).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {});
}

function dessinerEtat() {
  const b = $('#chercher');
  const enCours = Boolean(d.collecte.enCours);
  b.disabled = enCours;
  b.setAttribute('aria-busy', String(enCours));
  b.textContent = enCours ? 'Recherche en cours' : 'Chercher maintenant';
  let t = '';
  if (enCours) t = `${d.collecte.etape || 'Recherche'}… Tu peux continuer à utiliser l'application.`;
  else if (d.passage) {
    const p = d.passage;
    const quand = new Date(p.date).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
    const erreurs = [...p.sources.filter((s) => s.erreur && !s.fermee).map((s) => `${s.nom} : ${s.erreur}`), p.erreurIA && `IA : ${p.erreurIA}`].filter(Boolean);
    t = `Dernière recherche ${quand}, ${p.nouvelles} nouvelle${p.nouvelles > 1 ? 's' : ''}`;
    const lues = p.sources.filter((s) => !s.erreur).map((s) => `${s.nom} : ${s.trouvees} lue${s.trouvees > 1 ? 's' : ''}`);
    if (lues.length) t += ` (${lues.join(', ')})`;
    if (p.ia?.length) t += `. IA utilisée : ${p.ia.join(' ; ')}`;
    if (erreurs.length) t += `. ${erreurs.join('. ')}`;
    else if (d.enAttenteIA && d.iaPrete) t += `. ${d.enAttenteIA} à lire par l'IA`;
  }
  $('#etat').textContent = t;
}

const COLONNES = [
  ['lu', '<span aria-label="Lecture">Lu</span>'], ['entreprise', 'Société et adresse'], ['titre', 'Poste'], ['contrat', 'Contrat'],
  [null, 'Frontend'], [null, 'Backend'], [null, 'Autres outils'], ['experience', 'Expérience'], [null, 'Contact'], [null, 'Publiée sur'],
  ['publieeLe', 'Date'], ['km', 'Distance'], [null, ''],
];

// Sur téléphone, chaque ligne devient une fiche : le nom de la colonne passe devant la valeur.
const puces = (nom, liste) => `<td data-nom="${nom}" class="pile${liste.length ? '' : ' rien'}">${liste.map((x) => `<span class="puce">${esc(x)}</span>`).join('') || vide}</td>`;
const cellule = (nom, valeur, classe = '') => `<td data-nom="${nom}" class="${classe}${valeur ? '' : ' rien'}">${esc(valeur) || vide}</td>`;

const etoile = (o) => {
  const titre = o.favori ? 'Retirer des favoris' : 'Ajouter aux favoris';
  return `<button data-favori aria-pressed="${Boolean(o.favori)}" title="${titre}" aria-label="${titre}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z"/></svg><span>Favori</span></button>`;
};

async function basculerFavori(o) {
  const r = await modifier(o.id, { favori: !o.favori });
  if (r) dire(r.favori ? 'Ajoutée aux favoris.' : 'Retirée des favoris.', 'Annuler', () => modifier(o.id, { favori: !r.favori }));
  return r;
}

function dessinerTableau(liste) {
  $('#tri').value = `${tri.champ}:${tri.sens}`;
  const zone = $('#tableau');
  if (!liste.length) {
    if (vue === 'favoris') {
      zone.innerHTML = '<div class="vide"><h2>Aucun favori pour le moment</h2><p>Touche l\'étoile d\'une annonce pour la garder ici.</p><button data-aller="tableau">Voir les annonces</button></div>';
      return;
    }
    const aucune = !d.offres.length;
    const prete = d.sources.some((s) => s.prete);
    zone.innerHTML = aucune && !prete
      ? `<div class="vide"><h2>Il manque une source d'annonces</h2><p>Pour remplir le tableau, ajoute la clé de La bonne alternance ou le script de tes mails dans les réglages.</p><button class="fort" data-aller="reglages">Ouvrir les réglages</button></div>`
      : aucune
        ? `<div class="vide"><h2${d.collecte.enCours ? ' class="attente"' : ''}>${d.collecte.enCours ? 'Recherche en cours' : 'Aucune annonce pour le moment'}</h2><p>${d.collecte.enCours ? 'Les premières annonces arrivent dans quelques instants.' : 'Lance une recherche, ou élargis le rayon et les mots-clés dans les réglages.'}</p></div>`
        : `<div class="vide"><h2>Aucune annonce avec ces filtres</h2><p>Retire un filtre pour en voir plus.</p><button data-effacer>Effacer les filtres</button></div>`;
    return;
  }
  const tete = COLONNES.map(([c, nom]) => {
    const actif = c && tri.champ === c;
    return `<th scope="col"${actif ? ` aria-sort="${tri.sens > 0 ? 'ascending' : 'descending'}"` : ''}>${c ? `<button data-tri="${c}">${nom}${actif ? (tri.sens > 0 ? ' ↑' : ' ↓') : ''}</button>` : nom}</th>`;
  }).join('');
  const lignes = liste.slice(0, limite).map((o) => `
    <tr data-id="${o.id}" class="${o.lu ? '' : 'nonlue'}">
      <td class="point"><button data-lu aria-label="${o.lu ? 'Marquer comme non lue' : 'Marquer comme lue'}" title="${o.lu ? 'Marquer comme non lue' : 'Marquer comme lue'}"></button></td>
      <td class="societe"><span>${esc(o.entreprise) || 'Société non précisée'}</span><small>${esc(o.adresse || o.ville)}</small></td>
      <td class="poste"><button class="lien" data-ouvrir>${esc(o.titre)}</button></td>
      <td class="contrat${o.contrat ? '' : ' rien'}">${o.contrat ? `<span class="etiquette" data-contrat="${esc(o.contrat)}">${esc(o.contrat)}</span>` : vide}</td>
      ${puces('Frontend', o.front)}
      ${puces('Backend', o.back)}
      ${puces('Outils', o.outils)}
      ${cellule('Expérience', o.experience, '')}
      ${cellule('Contact', o.contact, 'contact')}
      ${cellule('Publiée sur', sites(o).join(', '))}
      ${cellule('Date', jour(o.publieeLe), 'nb')}
      ${cellule('Distance', o.km === null ? '' : `${nf.format(o.km)} km`, 'nb')}
      <td class="geste">${etoile(o)}${o.statut === 'active' ? `<button data-supprimer title="Supprimer" aria-label="Supprimer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span>Supprimer</span></button>` : '<button data-remettre>Remettre</button>'}</td>
    </tr>`).join('');
  zone.innerHTML = `<table><thead><tr>${tete}</tr></thead><tbody>${lignes}</tbody></table>${liste.length > limite ? `<div class="suite"><button data-suite>Afficher ${Math.min(PAR_PAGE, liste.length - limite)} annonces de plus</button></div>` : ''}`;
}

let carte;
let calque;
let cadre = '';
function dessinerCarte(liste) {
  const { lat, lon, libelle } = d.reglages.centre;
  if (!carte) {
    carte = L.map('fond');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(carte);
    calque = L.layerGroup().addTo(carte);
  }
  carte.invalidateSize();
  calque.clearLayers();
  // Les annonces situées au même point (souvent le centre d'une ville) partagent un seul repère.
  const lieux = new Map();
  for (const o of liste) {
    if (o.km === null) continue;
    const k = `${o.lat.toFixed(3)},${o.lon.toFixed(3)}`;
    lieux.set(k, [...(lieux.get(k) ?? []), o]);
  }
  for (const groupe of lieux.values()) {
    const contenu = document.createElement('div');
    contenu.innerHTML = `<strong>${esc(groupe[0].ville || groupe[0].adresse)}</strong>, ${nf.format(groupe[0].km)} km<ul>${groupe.map((o) => `<li>${esc(o.entreprise || 'Société non précisée')}<br><button class="lien" data-fiche="${o.id}">${esc(o.titre)}</button></li>`).join('')}</ul>`;
    contenu.addEventListener('click', (e) => { const id = e.target.dataset?.fiche; if (id) ouvrir(id); });
    const n = groupe.length;
    L.circleMarker([groupe[0].lat, groupe[0].lon], { radius: Math.min(7 + Math.sqrt(n) * 2, 24), color: '#fff', weight: 2, fillColor: '#684ba3', fillOpacity: 0.88 })
      .bindTooltip(n > 1 ? `${groupe[0].ville || groupe[0].adresse} : ${n} annonces` : (groupe[0].entreprise || groupe[0].titre))
      .bindPopup(contenu, { minWidth: 230 }).addTo(calque);
  }
  L.circleMarker([lat, lon], { radius: 7, color: '#35264f', weight: 3, fillColor: '#efcb86', fillOpacity: 1 }).bindTooltip(`Chez toi : ${libelle}`).addTo(calque);
  const nouveau = `${lat},${lon},${d.reglages.rayon}`;
  if (cadre !== nouveau) {
    cadre = nouveau;
    carte.fitBounds(L.latLng(lat, lon).toBounds(d.reglages.rayon * 2000));
  }
  const sans = liste.filter((o) => o.km === null).length;
  $('#sans-lieu').textContent = sans ? `${sans} annonce${sans > 1 ? 's' : ''} sans lieu précis, visible${sans > 1 ? 's' : ''} seulement dans le tableau.` : '';
}

function dessinerStats(liste) {
  const zone = $('#stats');
  const total = liste.length;
  if (!total) { zone.innerHTML = '<p>Aucune annonce avec ces filtres.</p>'; return; }
  const compter = (lire) => {
    const n = new Map();
    for (const o of liste) for (const v of new Set([lire(o)].flat())) if (v) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
  };
  const tranche = (km) => (km === null ? 'Lieu inconnu' : km < 10 ? 'Moins de 10 km' : km < 25 ? '10 à 25 km' : km < 50 ? '25 à 50 km' : '50 km et plus');
  const ordre = ['Moins de 10 km', '10 à 25 km', '25 à 50 km', '50 km et plus', 'Lieu inconnu'];
  // Télétravail et lieux non précisés viennent après les villes, même quand la liste est coupée.
  const horsVille = ['Télétravail', 'Lieu non précisé'];
  const lieux = compter((o) => o.villeComptee);
  const villes = [...lieux.filter(([v]) => !horsVille.includes(v)).slice(0, 10), ...lieux.filter(([v]) => horsVille.includes(v))];
  const groupes = [
    ['Frontend', compter((o) => o.front), 'stack'],
    ['Backend', compter((o) => o.back), 'stack'],
    ['Autres outils', compter((o) => o.outils), 'stack'],
    ['Sociétés qui publient le plus', compter((o) => o.entreprise), 'texte'],
    ['Contrat', compter((o) => o.contrat || 'Non précisé'), 'contrat'],
    ['Expérience', compter((o) => o.experience || 'Non précisée'), null],
    ['Villes', villes, 'ville'],
    ['Distance', compter((o) => tranche(o.km)).sort((a, b) => ordre.indexOf(a[0]) - ordre.indexOf(b[0])), null],
    ['Sites', compter(sites), 'site'],
  ];
  const cliquable = (filtre, nom) => filtre && !/^Non précisé/.test(nom);
  zone.innerHTML = `<p class="aide">Sur les ${nf.format(total)} annonces retenues par les filtres. Clique sur un nom pour voir ses annonces.</p><div class="groupes">${groupes.filter(([, l]) => l.length).map(([titre, l, filtre]) => {
    const max = Math.max(...l.map((x) => x[1]));
    return `<section><h2>${titre}</h2><table class="barres"><tbody>${l.slice(0, 12).map(([nom, n]) => `<tr title="${esc(nom)} : ${n} annonce${n > 1 ? 's' : ''} sur ${total}"><th scope="row">${cliquable(filtre, nom) ? `<button data-filtre="${filtre}" data-valeur="${esc(nom)}">${esc(nom)}</button>` : esc(nom)}</th><td><i style="width:${(n / max) * 100}%"></i></td><td>${nf.format(n)} · ${Math.round((n / total) * 100)} %</td></tr>`).join('')}</tbody></table></section>`;
  }).join('')}</div>`;
}

/* ---------- Sociétés à contacter ---------- */

const choixSocietes = { texte: '', etat: '' };
const ETATS_SOCIETE = { '': 'À contacter', contactee: 'Contactées', retiree: 'Retirées' };
const societesDe = (etat) => (d.societes ?? []).filter((s) => s.etat === etat);
const titreSocietes = () => `${pluriel(societesDe('').length, 'société')} à contacter`;

// La Bonne Boite ne donne pas la page LinkedIn : le lien ouvre la recherche de sociétés sur ce nom, sans sa forme juridique.
const lienLinkedIn = (nom) => `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(nom.replace(/\s+(SASU?|SARL|EURL|SA|SNC|SCOP)$/i, ''))}`;

function dessinerSocietes() {
  const zone = $('#societes');
  if (!(d.societes ?? []).length) {
    const cles = d.reglages.cles?.francetravailId && d.reglages.cles?.francetravailSecret;
    const erreur = d.bilanSocietes?.erreur;
    zone.innerHTML = `<div class="vide"><h2>${cles ? 'Aucune société pour le moment' : 'Il manque les clés France Travail'}</h2>
      <p>${erreur ? `La Bonne Boite : ${esc(erreur)}.` : cles ? 'Lance une recherche avec « Chercher maintenant ».' : "La Bonne Boite repère les sociétés qui recrutent des développeurs, même sans annonce. Ajoute cette API à ton application francetravail.io, puis colle ses clés dans les réglages."}</p>
      <button data-aller="reglages">Ouvrir les réglages</button></div>`;
    return;
  }
  if (!$('#chercher-societe')) {
    zone.innerHTML = `<p class="chapeau">Elles recrutent souvent des développeurs autour de chez toi, même sans annonce en ligne. Une candidature spontanée peut suffire.</p>
      <form id="chercher-societe"><input type="search" name="texte" placeholder="Société, ville, activité…" aria-label="Rechercher une société">
      <select name="etat" aria-label="Sociétés affichées"></select></form>
      <ul class="societes"></ul><p class="aide">Source : France Travail, La Bonne Boite. Liste relue une fois par semaine.</p>`;
    const form = $('#chercher-societe');
    form.texte.value = choixSocietes.texte;
    form.oninput = () => { Object.assign(choixSocietes, { texte: form.texte.value, etat: form.etat.value }); dessinerSocietes(); };
    form.onsubmit = (e) => e.preventDefault();
  }
  const choix = $('#chercher-societe').etat;
  choix.innerHTML = Object.entries(ETATS_SOCIETE).map(([v, nom]) => `<option value="${v}">${nom} (${societesDe(v).length})</option>`).join('');
  choix.value = choixSocietes.etat;
  const mots = plat(choixSocietes.texte).split(/\s+/).filter(Boolean);
  const liste = societesDe(choixSocietes.etat).filter((s) => { const foin = plat(`${s.nom} ${s.ville} ${s.activite}`); return mots.every((m) => foin.includes(m)); })
    .sort((a, b) => b.fort - a.fort || b.potentiel - a.potentiel || (a.km ?? 1e9) - (b.km ?? 1e9));
  $('.societes', zone).innerHTML = liste.slice(0, 300).map((s) => `<li data-siret="${esc(s.siret)}">
      <div><h2>${esc(s.nom)}</h2><p>${[esc(s.ville), s.km === null ? '' : `${nf.format(s.km)} km`].filter(Boolean).join(', ')}</p></div>
      <div><p>${esc(s.activite)}</p><p>${esc(s.effectif)}</p>${s.fort ? '<span class="puce">Recrute beaucoup</span>' : ''}</div>
      <div class="liens"><a href="${lienLinkedIn(s.nom)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>
        <a href="https://www.google.com/search?q=${encodeURIComponent(`${s.nom} ${s.ville} recrutement contact`)}" target="_blank" rel="noopener noreferrer">Chercher un contact</a>
        <a href="https://annuaire-entreprises.data.gouv.fr/etablissement/${encodeURIComponent(s.siret)}" target="_blank" rel="noopener noreferrer">Fiche officielle</a></div>
      <div class="gestes">${s.etat === '' ? '<button data-etat="contactee">Contactée</button><button data-etat="retiree">Retirer</button>' : '<button data-etat="">Remettre à contacter</button>'}</div></li>`).join('') || '<li>Aucune société avec cette recherche.</li>';
}

$('#societes').addEventListener('click', essayer(async (e) => {
  if (e.target.dataset.aller) return aller(e.target.dataset.aller);
  const { etat } = e.target.dataset;
  const siret = e.target.closest('[data-siret]')?.dataset.siret;
  if (etat === undefined || !siret) return;
  const s = d.societes.find((x) => x.siret === siret);
  const avant = s.etat;
  const changer = async (v) => { s.etat = (await api(`societes/${siret}`, 'PATCH', { etat: v })).etat; dessiner(); };
  await changer(etat);
  dire(etat === 'contactee' ? `${s.nom} est notée comme contactée.` : etat ? `${s.nom} est retirée.` : `${s.nom} est à contacter.`, 'Annuler', essayer(() => changer(avant)));
}));

/* ---------- Fiche d'une annonce ---------- */

const fiche = $('#fiche');

const ouvrir = essayer(async (id) => {
  const o = await api(`offres/${id}`);
  dessinerFiche(o);
  if (!fiche.open) fiche.showModal();
  fiche.scrollTop = 0;
  if (!o.lu) modifier(id, { lu: true });
});

function dessinerFiche(o) {
  const textes = new Map();
  for (const p of o.publications) textes.set(p.texte, [...(textes.get(p.texte) ?? []), p]);
  const separable = o.publications.length > 1;
  const incomplete = o.publications.every((p) => p.partiel || !p.texte);
  const ligne = (t, v) => (v ? `<dt>${t}</dt><dd>${esc(v)}</dd>` : '');
  const champ = (nom, titre) => `<label class="champ"><span>${titre}</span><input name="${nom}" value="${esc(o[nom])}"></label>`;
  fiche.innerHTML = `<div class="dedans">
    <div class="haut"><div><h2>${esc(o.titre)}</h2><p style="margin:0">${esc(o.entreprise || 'Société non précisée')}</p></div><button data-fermer>Fermer</button></div>
    <div class="actions">
      ${etoile(o)}
      <button data-nonlue>Marquer comme non lue</button>
      ${o.statut === 'active' ? '<button data-oter>Supprimer</button>' : '<button data-remettre>Remettre dans le tableau</button>'}
    </div>
    ${incomplete ? `<form id="completer">
      <h2>Compléter depuis l'annonce</h2>
      <p>Ouvre l'annonce, copie tout son texte et colle-le ici. Le contrat, le salaire, la stack et le contact se remplissent s'ils y figurent.</p>
      ${o.publications.filter((p) => p.url).map((p) => `<p class="lienannonce"><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Ouvrir sur ${esc(p.site)}</a><button type="button" data-copier="${esc(p.url)}">Copier le lien</button></p>`).join('')}
      <label class="champ"><span>Texte complet</span><textarea name="texte" rows="5" required></textarea></label>
      <button class="fort">Remplir la fiche</button>
    </form>` : ''}
    <dl>
      ${ligne('Écartée', o.statut === 'ecartee' ? o.motif : '')}
      ${ligne('Adresse', o.adresse || o.ville)}
      ${ligne('Distance', o.km === null ? '' : `${nf.format(o.km)} km à vol d'oiseau`)}
      ${ligne('Secteur', o.secteur)}
      ${ligne('Taille', o.effectif)}
      ${ligne('Contrat', o.contrat)}
      ${ligne('Salaire', o.salaire)}
      ${ligne('Expérience', o.experience)}
      ${ligne('Contact', o.contact)}
      ${ligne('Frontend', o.front.join(', '))}
      ${ligne('Backend', o.back.join(', '))}
      ${ligne('Autres outils', o.outils.join(', '))}
    </dl>
    <details>
      <summary>Corriger ou compléter</summary>
      <form id="corriger">
        <div class="duo">${champ('titre', 'Poste')}${champ('entreprise', 'Société')}</div>
        ${champ('adresse', 'Adresse')}
        <div class="duo">${champ('experience', 'Expérience')}
        <label class="champ"><span>Contrat</span><select name="contrat"><option value="">Non précisé</option>${['Alternance', 'Stage', 'CDI', 'CDD', 'Autre'].map((c) => `<option${c === o.contrat ? ' selected' : ''}>${c}</option>`).join('')}</select></label></div>
        <div class="duo">${champ('salaire', 'Salaire')}${champ('contact', 'Contact')}</div>
        <label class="champ"><span>Note personnelle</span><textarea name="note" rows="3">${esc(o.note)}</textarea></label>
        <button class="fort">Enregistrer</button>
      </form>
    </details>
    ${o.note ? `<div class="annonce"><h2>Ma note</h2><div class="texte">${esc(o.note)}</div></div>` : ''}
    ${[...textes].map(([texte, pubs]) => `<div class="annonce"><h2>Texte de l'annonce</h2>
      <p>${pubs.map((p) => `${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.site)}</a>` : esc(p.site)}${p.date ? `, ${jour(p.date)}` : ''}${separable ? ` <button class="lien" data-separer="${esc(p.cle)}">Ce n'est pas la même offre</button>` : ''}`).join('<br>')}</p>
      <div class="texte">${esc(texte) || 'Texte non fourni.'}</div>
      ${texte && !incomplete ? `<button data-retoucher="${esc(pubs[0].cle)}">Modifier le texte</button>` : ''}</div>`).join('')}
  </div>`;
  const relire = async () => dessinerFiche(await api(`offres/${o.id}`));
  const envoyerTexte = async (corps) => {
    const r = await api(`offres/${o.id}/texte`, 'POST', corps);
    remplacer(r);
    dessiner();
    await relire();
    if (corps.lire === false || !d.iaPrete) dire('Texte enregistré.');
    else if (r.ia) dire("Texte enregistré et lu par l'IA.");
    else dire("Texte enregistré. L'IA n'a pas pu le lire maintenant, elle réessaiera à la prochaine recherche.");
  };
  $('[data-favori]', fiche).onclick = async () => { if (await basculerFavori(o)) relire(); };
  $('[data-fermer]', fiche).onclick = () => fiche.close();
  $('[data-nonlue]', fiche).onclick = () => { modifier(o.id, { lu: false }); fiche.close(); };
  $('[data-oter]', fiche)?.addEventListener('click', () => { fiche.close(); supprimer(o.id); });
  $('[data-remettre]', fiche)?.addEventListener('click', async () => { await modifier(o.id, { statut: 'active' }); relire(); });
  for (const b of $$('[data-separer]', fiche)) {
    b.onclick = essayer(async () => {
      await api(`offres/${o.id}/separer`, 'POST', { cle: b.dataset.separer });
      await charger();
      await relire();
      dire('Les deux offres ont maintenant chacune leur ligne.');
    });
  }
  $('#corriger', fiche).onsubmit = async (e) => {
    e.preventDefault();
    if (await modifier(o.id, Object.fromEntries(new FormData(e.target)))) { await relire(); dire('Enregistré.'); }
  };
  $('#completer', fiche)?.addEventListener('submit', essayer(async (e) => {
    e.preventDefault();
    const envoi = $('.fort', e.target);
    const rendre = occuper(envoi, 'Lecture en cours');
    try { await envoyerTexte({ texte: e.target.texte.value }); } finally { rendre(); }
  }));
  for (const b of $$('[data-retoucher]', fiche)) {
    b.onclick = () => {
      const bloc = b.closest('.annonce');
      const zone = $('.texte', bloc);
      const form = document.createElement('form');
      form.className = 'retoucher';
      form.innerHTML = `<label class="champ"><span>Texte à corriger</span><textarea name="texte" rows="14" required></textarea></label>
        <p class="aide">La nouvelle lecture ne touche pas aux champs que tu as corrigés toi-même.</p>
        <button class="fort" value="lire">Enregistrer et relire</button> <button value="garder">Enregistrer seulement</button> <button type="button" data-annuler>Annuler</button>`;
      form.texte.value = zone.textContent;
      zone.hidden = b.hidden = true;
      bloc.append(form);
      form.texte.focus({ preventScroll: true });
      form.scrollIntoView({ block: 'start' });
      $('[data-annuler]', form).onclick = () => { form.replaceWith(); zone.hidden = b.hidden = false; };
      form.onsubmit = essayer(async (e) => {
        e.preventDefault();
        const lire = e.submitter?.value !== 'garder';
        const rendre = occuper(e.submitter ?? $('.fort', form), lire ? 'Lecture en cours' : 'Enregistrement');
        try { await envoyerTexte({ texte: form.texte.value, cle: b.dataset.retoucher, lire }); } finally { rendre(); }
      });
    };
  }
  for (const b of $$('[data-copier]', fiche)) b.onclick = essayer(async () => { await navigator.clipboard.writeText(b.dataset.copier); dire('Lien copié.'); });
}
fiche.addEventListener('click', (e) => { if (e.target === fiche) fiche.close(); });

/* ---------- Ajout depuis un autre site ---------- */

// Exécuté sur la page de l'annonce, au clic sur le favori. Lit la description structurée
// que la plupart des sites d'emploi publient pour Google, sinon le texte affiché.
function lireLaPage(cible) {
  const trouver = (x) => {
    if (!x || typeof x !== 'object') return null;
    if (Array.isArray(x)) return x.map(trouver).find(Boolean);
    return [x['@type']].flat().includes('JobPosting') ? x : trouver(x['@graph']);
  };
  let j = null;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { j = j || trouver(JSON.parse(s.textContent)); } catch { /* bloc illisible */ }
  }
  const choisi = String(getSelection());
  const lieu = [j?.jobLocation].flat()[0]?.address;
  const a = {
    url: location.href,
    site: location.hostname,
    titre: j?.title || document.querySelector('h1')?.innerText || document.title,
    entreprise: j?.hiringOrganization?.name || '',
    lieu: typeof lieu === 'string' ? lieu : [lieu?.streetAddress, lieu?.postalCode, lieu?.addressLocality].filter(Boolean).join(' '),
    contrat: [j?.employmentType].flat().join(' '),
    date: j?.datePosted || '',
    texte: (choisi.length > 80 ? choisi : j?.description || (document.querySelector('main') || document.body).innerText).slice(0, 25000),
  };
  window.open(`${cible}/#annonce=${encodeURIComponent(JSON.stringify(a))}`, '_blank');
}
const favori = () => `javascript:${encodeURIComponent(`(${lireLaPage})(${JSON.stringify(location.origin)})`)}`;

const NOMS = { linkedin: 'LinkedIn', indeed: 'Indeed', glassdoor: 'Glassdoor', hellowork: 'HelloWork', welcometothejungle: 'Welcome to the Jungle', apec: 'Apec', francetravail: 'France Travail', meteojob: 'Meteojob', monster: 'Monster', jobteaser: 'JobTeaser' };
const nomSite = (h) => NOMS[Object.keys(NOMS).find((k) => String(h).split('.').includes(k))] ?? String(h ?? '').replace(/^www\./, '');
const CONTRATS_GOOGLE = { FULL_TIME: '', PART_TIME: '', INTERN: 'Stage', TEMPORARY: 'CDD', CONTRACTOR: 'Autre' };

// Le texte peut arriver en HTML, parfois avec ses balises échappées. Le document analysé reste inerte.
function lisible(brut) {
  let t = String(brut ?? '');
  for (let i = 0; i < 2 && /(<|&lt;)\/?(p|br|li|ul|div|strong)\b/i.test(t); i++) {
    t = new DOMParser().parseFromString(t.replace(/<(br|\/p|\/li|\/div|\/h\d)\b[^>]*>/gi, '\n$&'), 'text/html').body.textContent;
  }
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

function ouvrirSaisie(a = {}) {
  const s = $('#saisie');
  const texte = lisible(a.texte);
  const devine = String(a.contrat ?? '').split(' ').map((x) => CONTRATS_GOOGLE[x]).find(Boolean) ?? '';
  const champ = (nom, titre, v, plus = '') => `<label class="champ"><span>${titre}</span><input name="${nom}" value="${esc(v)}" ${plus}></label>`;
  s.innerHTML = `<form class="dedans">
    <div class="haut"><h2>Ajouter une annonce</h2><button type="button" data-fermer>Fermer</button></div>
    <p class="aide">${a.url ? 'Vérifie les champs, puis enregistre.' : 'Pour les annonces trouvées à la main. Sur LinkedIn, Indeed ou HelloWork, le bouton des Réglages remplit ce formulaire tout seul.'}</p>
    ${champ('titre', 'Poste', String(a.titre ?? '').trim(), 'required')}
    <div class="duo">${champ('entreprise', 'Société', a.entreprise)}${champ('lieu', 'Adresse ou ville', a.lieu)}</div>
    <div class="duo">${champ('site', 'Site', nomSite(a.site))}
    <label class="champ"><span>Contrat</span><select name="contrat"><option value="">À déduire du texte</option>${['Alternance', 'Stage', 'CDI', 'CDD', 'Autre'].map((c) => `<option${c === devine ? ' selected' : ''}>${c}</option>`).join('')}</select></label></div>
    ${champ('url', 'Lien', a.url, 'type="url"')}
    <label class="champ"><span>Texte de l'annonce</span><textarea name="texte" rows="9">${esc(texte)}</textarea></label>
    <button class="fort">Enregistrer</button>
  </form>`;
  $('[data-fermer]', s).onclick = () => s.close();
  $('form', s).onsubmit = essayer(async (e) => {
    e.preventDefault();
    const b = $('.fort', s);
    const rendre = occuper(b, 'Lecture en cours');
    try {
      const r = await api('offres', 'POST', { ...Object.fromEntries(new FormData(e.target)), date: a.date });
      s.close();
      await charger();
      if (r.supprimee) dire('Tu avais déjà supprimé cette offre.', 'La remettre', () => modifier(r.offre.id, { statut: 'active' }));
      else dire(r.nouvelle ? 'Annonce ajoutée.' : 'Offre déjà connue : le site a été ajouté à sa ligne.', 'Ouvrir', () => ouvrir(r.offre.id));
    } finally { rendre(); }
  });
  s.showModal();
}

function lireAdresse() {
  if (document.body.classList.contains('ferme')) return;
  const { hash, search } = location;
  if (hash.length < 2 && !search) return;
  history.replaceState(null, '', '/');
  if (hash.startsWith('#offre=')) return ouvrir(hash.slice(7));
  if (hash.startsWith('#annonce=')) {
    try { return ouvrirSaisie(JSON.parse(decodeURIComponent(hash.slice(9)))); } catch { return dire("L'annonce n'a pas pu être lue. Colle son texte à la main."); }
  }
  // Page partagée vers l'application installée (menu Partager d'Android).
  const q = new URLSearchParams(search);
  const texte = q.get('texte') ?? '';
  const url = q.get('lien') || texte.match(/https?:\/\/\S+/)?.[0];
  if (url || texte) ouvrirSaisie({ titre: q.get('titre') ?? '', url, texte: texte.replace(url, '').trim(), site: URL.canParse(url) ? new URL(url).hostname : '' });
}

/* ---------- Sites à consulter soi-même, dans les réglages ---------- */

function recherches() {
  const { centre, rayon } = d.reglages;
  const q = encodeURIComponent('alternance développeur full stack');
  const ville = encodeURIComponent(centre.ville || centre.libelle);
  return [
    { nom: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?keywords=${q}&location=${ville}` },
    { nom: 'Indeed', url: `https://fr.indeed.com/jobs?q=${q}&l=${ville}&radius=${rayon}` },
    { nom: 'HelloWork', url: `https://www.hellowork.com/fr-fr/emploi/recherche.html?k=${q}&l=${ville}&ray=${rayon}` },
    { nom: 'Welcome to the Jungle', url: `https://www.welcometothejungle.com/fr/jobs?query=${q}` },
    { nom: 'Glassdoor', url: 'https://www.glassdoor.fr/Emploi/index.htm' },
  ];
}

const liensSites = () => {
  const { liens = [], liensRetires = [], centre } = d.reglages;
  return centre ? [...recherches().filter((l) => !liensRetires.includes(l.nom)), ...liens] : [];
};

const garderLiens = async (corps) => { d.reglages = await api('reglages', 'POST', corps); dessinerSites(); };

function dessinerSites() {
  const zone = $('#sites');
  const actives = d.offres.filter((o) => o.statut === 'active');
  zone.innerHTML = `<fieldset><legend>Sites à consulter toi-même</legend>
    <p>Ces sites interdisent la collecte automatique. Ouvre ta recherche, puis garde les annonces qui te plaisent.</p>
    <ul class="sites">${liensSites().map((l, i) => {
    const gardees = actives.filter((o) => sites(o).includes(l.nom));
    const n = gardees.filter((o) => !o.lu).length;
    return `<li>
      <h2><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.nom)}</a>${n ? ` <b class="pastille" aria-label="${pluriel(n, 'non lue', 'non lues')}">${n}</b>` : ''}</h2>
      <p>${gardees.length ? `<button class="lien" data-voir="${esc(l.nom)}">${pluriel(gardees.length, 'annonce')} dans ton tableau</button>` : 'Aucune annonce gardée'}</p>
      <button class="lien discret" data-oter-site="${i}">Retirer</button></li>`;
  }).join('')}</ul>
    <form id="nouveau-lien"><h3>Ajouter un site</h3>
      <label class="champ"><span>Nom</span><input name="nom" maxlength="60" required placeholder="Apec"></label>
      <label class="champ"><span>Lien de ta recherche</span><input name="url" type="url" required placeholder="https://"></label>
      <button>Ajouter ce site</button></form></fieldset>
    <fieldset><legend>Garder une annonce depuis un site</legend>
      <p class="ordi">Fais glisser ce bouton dans la barre de favoris de ton navigateur. Devant une annonce, clique dessus : elle arrive ici, texte compris.</p>
      <p class="ordi"><a class="favori" id="favori">Garder l'annonce</a></p>
      <p class="tel">Copie le texte de l'annonce, puis colle-le ici. Sur Android, si l'application est installée, le menu Partager du site envoie déjà le lien ici.</p>
      <button data-coller>Coller une annonce</button></fieldset>`;
  $('#favori').href = favori();
  $('#favori').onclick = (e) => { e.preventDefault(); dire('Fais glisser ce bouton dans ta barre de favoris.'); };
  $('#nouveau-lien').onsubmit = essayer(async (e) => {
    e.preventDefault();
    const nom = e.target.nom.value.trim();
    const url = e.target.url.value.trim();
    if (liensSites().some((l) => plat(l.nom) === plat(nom))) throw new Error('Ce site est déjà dans la liste.');
    await garderLiens({ liens: [...(d.reglages.liens ?? []), { nom: NOMS[plat(nom).replace(/\W/g, '')] ?? nom, url }] });
  });
}

$('#reglages').addEventListener('click', essayer(async (e) => {
  const { voir, oterSite: retirer, coller } = e.target.dataset;
  if (voir) { f.reset(); f.site.value = voir; aller('tableau'); }
  if (coller !== undefined) ouvrirSaisie();
  if (retirer === undefined) return;
  const l = liensSites()[retirer];
  const { liens = [], liensRetires = [] } = d.reglages;
  const avant = { liens, liensRetires };
  await garderLiens(liens.includes(l) ? { liens: liens.filter((x) => x !== l) } : { liensRetires: [...liensRetires, l.nom] });
  dire(`${l.nom} retiré.`, 'Annuler', essayer(() => garderLiens(avant)));
}));

/* ---------- Notifications ---------- */

const enOctets = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const installee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const pushPossible = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const lireAbonnement = async () => (pushPossible ? (await navigator.serviceWorker.ready).pushManager.getSubscription() : null);

let installer;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; if (vue === 'reglages') dessinerPush(); });
navigator.serviceWorker?.addEventListener('message', async (e) => { await charger(); if (e.data.offre) ouvrir(e.data.offre); });

/** Au démarrage : l'appareil déjà abonné se signale de nouveau au serveur. */
async function preparerPush() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('/sw.js');
    const a = await lireAbonnement();
    if (a) await api('abonnement', 'POST', a.toJSON());
  } catch (e) { console.warn('Notifications :', e.message); }
}

async function activerPush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Les notifications sont bloquées. Autorise-les dans les réglages du navigateur ou du téléphone.');
  const { cle } = await api('abonnement');
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe();
  let a;
  try {
    a = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: enOctets(cle) });
  } catch { throw new Error("Ce navigateur n'a pas pu activer les notifications."); }
  await api('abonnement', 'POST', a.toJSON());
  dire('Notifications activées sur cet appareil.');
}

async function arreterPush() {
  const a = await lireAbonnement();
  if (!a) return;
  await api('abonnement', 'DELETE', { endpoint: a.endpoint });
  await a.unsubscribe();
}

async function dessinerPush() {
  const zone = $('#push');
  if (!zone) return;
  const a = await lireAbonnement().catch(() => null);
  let etat;
  if (iphone && !installee()) etat = "<p>Sur iPhone, installe d'abord l'application : bouton Partager de Safari, puis « Sur l'écran d'accueil ». Ouvre-la depuis son icône et reviens ici.</p>";
  else if (!pushPossible) etat = '<p>Ce navigateur ne gère pas les notifications.</p>';
  else if (a) etat = '<p>Activées sur cet appareil.</p><button data-push="essai">Envoyer un essai</button> <button data-push="arreter">Désactiver</button>';
  else etat = '<p>Un message quand une ou plusieurs annonces arrivent, même application fermée.</p><button data-push="activer" class="fort">Activer sur cet appareil</button>';
  zone.innerHTML = `${etat}${installer ? ' <button data-push="installer">Installer l\'application</button>' : ''}
    <p class="aide">${d.enLigne ? 'La recherche tourne en ligne quatre fois par jour, même téléphone éteint.' : "Pour l'instant, la recherche tourne sur cet ordinateur : elle s'arrête quand l'application y est fermée."}</p>`;
  for (const b of $$('button', zone)) {
    b.onclick = essayer(async () => {
      b.disabled = true;
      try {
        if (b.dataset.push === 'activer') await activerPush();
        if (b.dataset.push === 'arreter') await arreterPush();
        if (b.dataset.push === 'essai') { await api('essai', 'POST', { endpoint: a.endpoint }); dire('Essai envoyé.'); }
        if (b.dataset.push === 'installer') { await installer.prompt(); installer = null; }
      } finally { dessinerPush(); }
    });
  }
}

/* ---------- Réglages ---------- */

function dessinerReglages() {
  const r = d.reglages;
  const cle = (nom, titre) => secret(`cle.${nom}`, `${titre}${r.cles[nom] ? ', enregistrée' : ''}`, `autocomplete="off" placeholder="${r.cles[nom] ? 'Laisser vide pour la garder' : ''}"`);
  const modele = (nom, titre) => `<label class="champ"><span>${titre}</span><input name="iaModele${nom}" value="${esc(r[`iaModele${nom}`])}" autocomplete="off"></label>`;
  const relais = (nom, titre) => `<div>${cle(nom, titre)}${r.cles[nom] ? `<button type="button" class="retirer" data-retirer="${nom}">Retirer cette clé</button>` : ''}</div>`;
  $('#reglages').innerHTML = `<form>
    <fieldset><legend>Où chercher</legend>
      <label class="champ"><span>Mon adresse</span><input name="adresse" value="${esc(r.adresse)}" autocomplete="street-address"></label>
      <p class="aide">Point de départ des distances et de la recherche. Reconnue comme : ${esc(r.centre.libelle)}.</p>
      <div class="duo"><label class="champ"><span>Rayon en km</span><input type="number" name="rayon" min="1" max="200" value="${r.rayon}"></label>
      ${d.enLigne ? '' : `<label class="champ"><span>Chercher toutes les (heures)</span><input type="number" name="intervalleHeures" min="1" max="168" value="${r.intervalleHeures}"></label>`}</div>
      <label class="champ"><span>Métiers recherchés, un par ligne</span><textarea name="mots" rows="6">${esc(r.mots.join('\n'))}</textarea></label>
    </fieldset>
    <fieldset><legend>Sources automatiques</legend>
      <p class="aide">Toutes gratuites.</p>
      <p><a href="https://francetravail.io" target="_blank" rel="noopener">France Travail</a> : crée un compte, une application, puis ajoute-lui l'API « La Bonne Boite » pour remplir l'onglet Sociétés. Ses offres d'emploi, elles, sont réservées aux organismes qui ont un SIRET.</p>
      <div class="duo">${cle('francetravailId', 'Identifiant client')}${cle('francetravailSecret', 'Clé secrète')}</div>
      <p><a href="https://api.apprentissage.beta.gouv.fr" target="_blank" rel="noopener">La bonne alternance</a> : crée un compte, puis un jeton d'accès de production.</p>
      ${cle('labonnealternance', "Jeton d'accès")}
      <p><a href="https://developer.adzuna.com" target="_blank" rel="noopener">Adzuna</a> : agrégateur, donne seulement un extrait du texte. L'inscription peut demander une carte bancaire.</p>
      <div class="duo">${cle('adzunaId', 'Application ID')}${cle('adzunaCle', 'Application Key')}</div>
    </fieldset>
    <fieldset><legend>IA</legend>
      <p class="aide">Elle trie les annonces, remplit les colonnes et compare les doublons douteux. Sans IA, des règles simples font une première lecture.</p>
      ${d.enLigne ? '' : `<label class="champ"><span>Service</span><select name="iaFournisseur"><option value="gemini">Gemini, clé gratuite</option><option value="ollama"${r.iaFournisseur === 'ollama' ? ' selected' : ''}>Ollama, sur cet ordinateur</option></select></label>`}
      <p>Gemini gratuit : crée la clé sur <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>, sans carte bancaire.</p>
      <div class="duo">${cle('gemini', 'Clé Gemini gratuite')}${modele('Gemini', 'Modèle Gemini')}</div>
      <h3>Tes clés de relais, facultatives</h3>
      <p class="aide">Elles servent seulement quand Gemini gratuit est épuisé ou surchargé, dans l'ordre ci-dessous. Leur usage peut t'être facturé par le service. Sans clé ici, rien n'est dépensé : la lecture reprend au passage suivant.</p>
      ${relais('geminiPerso', 'Clé Gemini personnelle')}
      <p class="aide">Elle doit venir d'un autre projet Google que la clé gratuite : la limite est commune à toutes les clés d'un même projet.</p>
      <div class="duo">${relais('openai', 'Clé OpenAI')}${modele('Openai', 'Modèle OpenAI')}</div>
      <p class="aide">À créer sur <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com</a>, payant à l'usage.</p>
      <div class="duo">${relais('claude', 'Clé Claude')}${modele('Claude', 'Modèle Claude')}</div>
      <p class="aide">À créer sur <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a>, payant à l'usage.</p>
      ${d.enLigne ? '' : `<label class="champ"><span>Modèle Ollama</span><input name="iaModeleOllama" value="${esc(r.iaModeleOllama)}"></label>`}
    </fieldset>
    <button class="fort">Enregistrer</button>
  </form>
  <fieldset><legend>Offres reçues par mail</legend>
    <p>Un petit script, dans ton compte Google, envoie ici les mails du libellé Gmail « annabelle-alternance ». L'application en tire le poste, la société, la ville et le lien. Elle n'ouvre jamais les liens.</p>
    <ol>
      <li><button type="button" id="copier-script">Copier le script</button></li>
      <li>Ouvre <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">un nouveau projet Google Apps Script</a>, efface ce qui s'y trouve et colle le script.</li>
      <li>Choisis la fonction « installer », clique sur Exécuter et accepte l'autorisation.</li>
    </ol>
    <p class="aide">L'autorisation demandée par Google porte sur toute la boîte mail. Le script, lui, ne lit que ce libellé. Il contient un jeton personnel : ne le partage pas.</p>
    <p class="aide" id="etat-mails"></p></fieldset>
  <div id="sites"></div>
  <fieldset><legend>Connexions</legend><p>Vérifie que chaque service répond avec les clés enregistrées.</p>
    <button id="tester">Tester les connexions</button><ul id="connexions"></ul></fieldset>
  <fieldset><legend>Notifications</legend><div id="push"></div></fieldset>
  <fieldset><legend>Export</legend><p><a href="/api/export.csv">Télécharger les annonces en cours</a> pour Excel ou Numbers.</p></fieldset>
  <fieldset><legend>Mot de passe</legend>
    <form id="mdp">
      <input name="utilisateur" value="annonces" autocomplete="username" hidden>
      <div class="duo">${secret('actuel', 'Actuel', 'autocomplete="current-password" required')}
      ${secret('nouveau', 'Nouveau, 10 caractères au moins', 'autocomplete="new-password" minlength="10" maxlength="200" required')}</div>
      <button>Changer</button> <button type="button" id="sortir">Se déconnecter</button>
    </form>
  </fieldset>`;
  $('#mdp').onsubmit = essayer(async (e) => {
    e.preventDefault();
    await api('motdepasse', 'POST', { actuel: e.target.actuel.value, nouveau: e.target.nouveau.value });
    e.target.reset();
    preparerPush();
    dire('Mot de passe changé. Les autres appareils sont déconnectés.');
  });
  $('#sortir').onclick = essayer(async () => { await arreterPush().catch(() => {}); await api('session', 'DELETE'); location.reload(); });
  dessinerSites();
  dessinerPush();
  api('mails').then((m) => {
    $('#etat-mails').textContent = m.recus ? `Mails reçus : ${m.recus}, dont ${m.attente} à lire.${m.bilan?.erreur ? ` ${m.bilan.erreur}` : ''}` : 'Aucun mail reçu pour le moment.';
    $('#copier-script').onclick = essayer(async () => {
      const script = await (await fetch('script-gmail.txt')).text();
      await navigator.clipboard.writeText(script.replace('__ADRESSE__', location.origin).replace('__JETON__', m.jeton));
      dire('Script copié.');
    });
  }).catch((e) => dire(e.message));
  $('#tester').onclick = essayer(async (e) => {
    const b = e.target;
    const rendre = occuper(b, 'Test en cours');
    try {
      const l = await api('tester', 'POST', {});
      $('#connexions').innerHTML = l.map((x) => `<li data-etat="${x.etat}"><strong>${esc(x.nom)}</strong> <span>${esc(x.detail)}</span></li>`).join('');
    } finally { rendre(); }
  });
  for (const b of $$('[data-retirer]')) {
    b.onclick = essayer(async () => {
      await api('reglages', 'POST', { cles: { [b.dataset.retirer]: '' } });
      await charger();
      dessinerReglages();
      dire('Clé retirée.');
    });
  }
  $('#reglages form').onsubmit = essayer(async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const cles = {};
    for (const [k, x] of Object.entries(v)) if (k.startsWith('cle.') && x.trim()) cles[k.slice(4)] = x;
    await api('reglages', 'POST', { ...v, mots: v.mots.split('\n'), cles });
    await charger();
    dessinerReglages();
    if (d.sources.some((s) => s.prete)) dire('Réglages enregistrés.', 'Chercher maintenant', lancer);
    else dire('Réglages enregistrés.');
  });
}

/* ---------- Gestes ---------- */

function aller(v) {
  vue = v;
  for (const b of $$('nav button')) { if (b.dataset.vue === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  for (const s of $$('main > section')) s.hidden = s.id !== (v === 'favoris' ? 'tableau' : v); // les favoris s'affichent dans le même tableau
  if (v === 'reglages') dessinerReglages();
  dessiner();
}

const lancer = essayer(async () => {
  d.collecte = { enCours: true, etape: 'Recherche' };
  dessinerEtat();
  clearTimeout(suivi);
  suivi = setTimeout(suivre, 2000);
  // La réponse n'arrive qu'à la fin du passage. En ligne il est coupé après quelques minutes : on enchaîne tant qu'il en reste.
  try {
    await api('collecte', 'POST', {});
  } finally {
    await charger();
  }
  if (d.passage?.reste && !d.collecte.enCours) lancer();
});

async function suivre() {
  clearTimeout(suivi);
  if (document.body.classList.contains('ferme')) return;
  let attente = 60000;
  try {
    const avant = d.collecte.enCours;
    d.collecte = await api('collecte');
    if (d.collecte.enCours) attente = 3000;
    // La liste se rafraîchit à la fin du passage, et de temps en temps pendant.
    if (avant !== d.collecte.enCours || (d.collecte.enCours && Date.now() - (suivre.vu ?? 0) > 15000)) { suivre.vu = Date.now(); await charger(); } else dessinerEtat();
  } catch (e) { $('#etat').textContent = e.message; }
  suivi = setTimeout(suivre, attente);
}

$('nav').onclick = (e) => { const v = e.target.closest('button')?.dataset.vue; if (v) { aller(v); scrollTo(0, 0); } };
$('#chercher').onclick = lancer;
$('#ajouter').onclick = () => ouvrirSaisie();
function ouvrirPanneau(ouvert) {
  $('#panneau').hidden = !ouvert;
  $('#plus').setAttribute('aria-expanded', String(ouvert));
}
$('#plus').onclick = () => ouvrirPanneau($('#panneau').hidden);
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.avancee')) ouvrirPanneau(false); });
$('.avancee').addEventListener('keydown', (e) => { if (e.key === 'Escape') { ouvrirPanneau(false); $('#plus').focus(); } });
$('#tri').onchange = (e) => {
  const [champ, sens] = e.target.value.split(':');
  tri = { champ, sens: Number(sens) };
  localStorage.tri = JSON.stringify(tri);
  dessiner();
};
f.addEventListener('input', () => { limite = PAR_PAGE; dessiner(); });
f.addEventListener('reset', () => setTimeout(() => { limite = PAR_PAGE; dessiner(); }));
f.addEventListener('submit', (e) => e.preventDefault());

$('#tableau').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b?.dataset.tri) {
    tri = { champ: b.dataset.tri, sens: tri.champ === b.dataset.tri ? -tri.sens : b.dataset.tri === 'publieeLe' ? -1 : 1 };
    localStorage.tri = JSON.stringify(tri);
    return dessiner();
  }
  if (b && 'suite' in b.dataset) { limite += PAR_PAGE; return dessiner(); }
  if (b && 'effacer' in b.dataset) return f.reset();
  if (b?.dataset.aller) return aller(b.dataset.aller);
  const id = e.target.closest('tr[data-id]')?.dataset.id;
  if (!id || String(getSelection())) return;
  if (b && 'lu' in b.dataset) return modifier(id, { lu: !d.offres.find((o) => o.id === id).lu });
  if (b && 'favori' in b.dataset) return basculerFavori(d.offres.find((o) => o.id === id));
  if (b && 'supprimer' in b.dataset) return supprimer(id);
  if (b && 'remettre' in b.dataset) return modifier(id, { statut: 'active' });
  ouvrir(id);
});

$('#stats').addEventListener('click', (e) => {
  const { filtre, valeur } = e.target.dataset;
  if (!filtre) return;
  f[filtre].value = valeur;
  aller('tableau');
});

window.addEventListener('hashchange', lireAdresse);
montrerPorte();
