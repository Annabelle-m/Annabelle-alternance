import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { beforeEach, test } from 'node:test';

process.env.DOSSIER_DONNEES = 'memory://';
process.env.PAUSE_IA_MS = '0';
process.env.CODE_INSTALLATION = 'code-test';
process.env.CRON_SECRET = 'cron-test';
const vraiFetch = globalThis.fetch;
process.env.PAUSE_LBB_MS = '0';
const { appels, boites, erreurFT, reponseGemini, reponsesIA } = await import('./faux-reseau.js');
const { Carnet, lireReglages, ecrireReglages, lireValeur, requete } = await import('../src/base.js');
const { traiter } = await import('../src/app.js');
const { abonner, composer, envoyer } = await import('../src/notifications.js');
const { listerSocietes, marquerSociete } = await import('../src/societes.js');
const { deposerMails, etatMails, jetonMails, lienPropre, lireMail } = await import('../src/mails.js');
const { ajouter, changerTexte, collecter, tester } = await import('../src/collecte.js');
const { trouverContact, trouverContrat, trouverExperience, trouverStack, rangerStack, semblePertinent } = await import('../src/extraction.js');
const { comparer } = await import('../src/doublons.js');
const { distanceKm, villeComptee } = await import('../src/geo.js');

const CLES = { francetravailId: 'a', francetravailSecret: 'b', labonnealternance: 'c', adzunaId: 'd', adzunaCle: 'e', gemini: '', geminiPerso: '', openai: '', claude: '' };
const cles = async (c) => ecrireReglages({ ...await lireReglages(), cles: { ...CLES, ...c } });
const toutes = async () => (await Carnet.charger()).offres;
const offre = async (re) => (await toutes()).find((o) => re.test(o.titre));
const changer = async (re, champs) => {
  const c = await Carnet.charger();
  Object.assign(c.offres.find((o) => re.test(o.titre)), champs);
  await c.enregistrer();
};

beforeEach(async () => {
  await requete('delete from offres');
  await requete('delete from valeurs');
  await requete('delete from societes');
  await requete('delete from mails');
  await cles();
  reponseGemini.valeur = null;
  for (const k of Object.keys(reponsesIA)) delete reponsesIA[k];
  appels.length = 0;
});

test('regroupe la même offre publiée sur plusieurs sites', async () => {
  await collecter();
  assert.equal((await toutes()).length, 4);
  const o = await offre(/full/i);
  assert.deepEqual(o.publications.map((p) => p.site), ['France Travail', 'HelloWork', 'HelloWork']);
  assert.ok(o.publications.every((p) => p.texte.length > 100));
  assert.equal(o.contrat, 'Alternance');
  assert.equal(o.adresse, '1 rue Fictive 33000 Bordeaux');
  assert.match(o.contact, /recrutement@atelier-exemple\.fr/);
  assert.deepEqual((await offre(/Java/)).publications.map((p) => p.site), ['France Travail', 'Adzuna']);
  assert.equal(await offre(/commercial/), undefined);
  assert.equal((await offre(/Ingénieur IA/)).adresse, '3 RUE FICTIVE 33600 PESSAC');
});

test('une annonce supprimée ne revient pas, même republiée ailleurs', async () => {
  await cles({ labonnealternance: '' });
  await collecter();
  await changer(/full/i, { statut: 'supprimee' });
  await cles();
  await collecter();
  assert.equal((await toutes()).filter((o) => /full/i.test(o.titre)).length, 1);
  assert.equal((await offre(/full/i)).statut, 'supprimee');
});

test('un second passage ne change rien', async () => {
  await collecter();
  const avant = await toutes();
  await collecter();
  assert.deepEqual(await toutes(), avant);
});

test('un geste fait pendant une recherche est conservé', async () => {
  await cles({ gemini: 'k' });
  let fait;
  reponseGemini.valeur = (c) => {
    fait ??= changer(/Ingénieur IA/, { statut: 'supprimee', lu: true });
    return [...c.matchAll(/=== ANNONCE (\d+) ===\nTitre : (.*)/g)].map(([, n, titre]) => ({ numero: Number(n), pertinent: true, titre, entreprise: '', ville: '', contrat: 'CDI', front: [], back: ['Python'], outils: [], experience: '', contact: '' }));
  };
  await collecter();
  await fait;
  const o = await offre(/Ingénieur IA/);
  assert.deepEqual([o.statut, o.lu], ['supprimee', true]);
});

test('un seul passage à la fois', async () => {
  const r = await Promise.all([collecter(), collecter()]);
  assert.deepEqual(r.sort(), [false, true]);
  assert.equal((await toutes()).length, 4);
});

test("l'IA écarte le hors sujet, complète, et n'invente pas de contact", async () => {
  await cles({ gemini: 'k' });
  reponseGemini.valeur = (c) => [...c.matchAll(/=== ANNONCE (\d+) ===\nTitre : (.*)/g)].map(([, n, titre]) => ({
    numero: Number(n), pertinent: !/Java/.test(titre), titre, entreprise: '', ville: '', contrat: 'Inconnu', front: ['ReactJS'], back: ['Node'], outils: [], experience: '', contact: 'invente@faux.fr',
  }));
  await collecter();
  assert.equal((await offre(/Java/)).statut, 'ecartee');
  const o = await offre(/Ingénieur IA/);
  assert.deepEqual([o.front, o.back, o.contact, o.ia], [['React'], ['Node.js'], '', true]);
});

test("l'IA tranche les doublons douteux", async () => {
  for (const meme of [true, false]) {
    await requete('delete from offres');
    await cles({ gemini: 'k', francetravailId: '', labonnealternance: '', adzunaId: '' });
    reponseGemini.valeur = (c) => (c.includes('=== PAIRE') ? [{ numero: 0, meme_offre: meme }] : []);
    const corps = { entreprise: 'Fictive', lieu: 'Pessac', contrat: 'CDI', texte: '' };
    await ajouter({ ...corps, titre: 'Développeur web PHP Symfony', site: 'Indeed', url: 'https://a.fr/1' });
    await ajouter({ ...corps, titre: 'Développeur PHP Symfony', site: 'LinkedIn', url: 'https://b.fr/1' });
    assert.equal((await toutes()).length, 2);
    await collecter();
    const reste = await toutes();
    assert.equal(reste.length, meme ? 1 : 2);
    assert.ok(reste.every((o) => !o.doutes.length));
  }
});

test('quota IA dépassé : les annonces restent et attendent le prochain passage', async () => {
  await cles({ gemini: 'k' });
  reponseGemini.valeur = () => new Response(JSON.stringify({ error: { message: 'quota', details: [{ retryDelay: '3600s' }] } }), { status: 429 });
  await collecter();
  assert.equal((await toutes()).length, 4);
  assert.match((await lireValeur('passage')).erreurIA, /quota/);
});

const GEMINI = 'generativelanguage.googleapis.com';
const appelsVers = (hote) => appels.filter((a) => a.url.host === hote && a.options.body);
const plein = () => new Response(JSON.stringify({ error: { message: 'quota', details: [{ retryDelay: '3600s' }] } }), { status: 429, headers: { 'retry-after': '3600', 'content-type': 'application/json' } });
const trier = (c) => [...c.matchAll(/=== ANNONCE (\d+) ===/g)].map(([, n]) => ({ numero: Number(n), pertinent: true, titre: '', entreprise: '', ville: '', contrat: 'Inconnu', front: [], back: [], outils: [], experience: '', salaire: '', contact: '' }));

test('Gemini gratuit suffit : les clés personnelles ne servent pas', async () => {
  await cles({ gemini: 'g', geminiPerso: 'p', openai: 'a', claude: 'c' });
  reponseGemini.valeur = trier;
  await collecter();
  assert.deepEqual((await lireValeur('passage')).ia, ['Gemini gratuit']);
  assert.ok(appelsVers(GEMINI).every((a) => a.options.headers['x-goog-api-key'] === 'g'));
  assert.equal(appelsVers('api.anthropic.com').length + appelsVers('api.openai.com').length, 0);
});

test('Gemini gratuit épuisé : les clés personnelles prennent le relais, dans l’ordre', async () => {
  const passage = async () => { await requete('delete from offres'); appels.length = 0; await collecter(); return lireValeur('passage'); };
  await cles({ gemini: 'g', geminiPerso: 'p', openai: 'a', claude: 'c' });
  reponseGemini.valeur = (c, cle) => (cle === 'g' ? plein() : trier(c));
  assert.deepEqual((await passage()).ia, ['Gemini, ta clé']);
  assert.ok((await toutes()).every((o) => o.ia));
  assert.equal(appelsVers(GEMINI).filter((a) => a.options.headers['x-goog-api-key'] === 'g').length, 1, 'une clé épuisée n’est plus appelée pendant le passage');

  reponseGemini.valeur = () => new Response('{}', { status: 500 });
  reponsesIA.openai = trier;
  assert.deepEqual((await passage()).ia, [], 'une panne de Gemini ne déclenche pas de dépense');

  reponseGemini.valeur = plein;
  assert.deepEqual((await passage()).ia, ['OpenAI, ta clé']);
  assert.equal(appelsVers('api.anthropic.com').length, 0);

  reponsesIA.openai = () => new Response(JSON.stringify({ error: { code: 'insufficient_quota' } }), { status: 429 });
  reponsesIA.claude = trier;
  assert.deepEqual((await passage()).ia, ['Claude, ta clé']);
  const { output_config: sortie } = JSON.parse(appelsVers('api.anthropic.com')[0].options.body);
  assert.equal(sortie.format.schema.properties.liste.items.additionalProperties, false);

  reponsesIA.claude = () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }), { status: 400, headers: { 'content-type': 'application/json' } });
  assert.match((await passage()).erreurIA, /OpenAI, ta clé : crédit épuisé ; Claude, ta clé : crédit épuisé/);
});

test('le texte collé se corrige et se relit sans perdre les corrections à la main', async () => {
  await cles({ gemini: 'g' });
  const lus = [];
  reponseGemini.valeur = (c) => {
    if (c.includes('=== PAIRE')) return [];
    lus.push(c);
    return trier(c).map((a) => ({ ...a, contrat: 'CDI', salaire: /35 k€/.test(c) ? '35 k€' : '', experience: '2 ans', back: /Java, 35/.test(c) ? ['Java'] : [] }));
  };
  const suite = ' Une annonce fictive assez longue pour être acceptée par le contrôle.';
  const { offre: { id } } = await ajouter({ titre: 'Développeur', entreprise: 'Fictive', lieu: 'Pessac', texte: '', url: 'https://a.fr/9' });
  const envoyer = async (texte, lire = true) => {
    const c = await Carnet.charger(id);
    await changerTexte(c, c.offres[0], { texte: texte + suite, lire });
    return (await Carnet.charger(id)).offres[0];
  };
  let o = await envoyer('Java, 35 k€. Contact : rh@fictive.fr.');
  assert.deepEqual([o.salaire, o.back, o.contact, o.experience], ['35 k€', ['Java'], 'rh@fictive.fr', '2 ans']);
  const c = await Carnet.charger(id);
  Object.assign(c.offres[0], { experience: 'Débutant accepté', modifies: ['experience'] });
  await c.enregistrer();

  const avant = lus.length;
  o = await envoyer('Python.', false);
  assert.equal(lus.length, avant, 'enregistrer seulement n’appelle pas l’IA');
  assert.ok(o.publications[0].texte.startsWith('Python.'));
  assert.equal(o.salaire, '35 k€');

  o = await envoyer('Python.');
  assert.ok(lus.at(-1).includes('Python.') && !lus.at(-1).includes('Java, 35'));
  assert.deepEqual([o.salaire, o.back, o.contact, o.experience, o.statut], ['', ['Python'], '', 'Débutant accepté', 'active']);
});

test('villes des stats : écritures regroupées, télétravail et lieux vagues à part', () => {
  const attendu = { Bordeaux: 'Bordeaux', '33 - BORDEAUX': 'Bordeaux', 'Bordeaux (33)': 'Bordeaux', 'Bordeaux Cedex 9': 'Bordeaux', '33000 Bordeaux': 'Bordeaux', "Villenave-d'Ornon": "Villenave-d'Ornon", 'Le Bouscat': 'Le Bouscat', 'SAINT-MÉDARD-EN-JALLES': 'Saint-Médard-en-Jalles', Remote: 'Télétravail', 'À distance': 'Télétravail', France: 'Lieu non précisé', Job: 'Lieu non précisé', '': 'Lieu non précisé' };
  for (const [lieu, ville] of Object.entries(attendu)) assert.equal(villeComptee(lieu), ville, lieu);
});

test('un favori reste favori après une fusion et n’est plus écarté par l’IA', async () => {
  await cles({ labonnealternance: '', adzunaId: '' });
  await collecter();
  await changer(/full/i, { favori: true, manuelle: true, ia: false });
  await cles({ francetravailId: '', gemini: 'g' });
  reponseGemini.valeur = (c) => trier(c).map((a) => ({ ...a, pertinent: false }));
  await collecter();
  const o = await offre(/full/i);
  assert.deepEqual([o.favori, o.statut, o.publications.length], [true, 'active', 3]);
});

test('deux postes différents de la même société gardent chacun leur ligne', async () => {
  const c = { entreprise: 'Fictive', lieu: 'Pessac', texte: '' };
  await ajouter({ ...c, titre: 'Développeur Java', contrat: 'CDI', url: 'https://a.fr/1' });
  await ajouter({ ...c, titre: 'Data scientist', contrat: 'CDI', url: 'https://a.fr/2' });
  await ajouter({ ...c, titre: 'Développeur Java', contrat: 'Stage', url: 'https://a.fr/3' });
  assert.equal((await toutes()).length, 3);
});

test('rien ne sort sans mot de passe', async (t) => {
  const serveur = createServer(traiter);
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  t.after(() => serveur.close());
  const racine = `http://127.0.0.1:${serveur.address().port}`;
  const appel = (chemin, methode = 'GET', corps, entetes = {}) => vraiFetch(`${racine}/api/${chemin}`, { method: methode, body: corps && JSON.stringify(corps), headers: { origin: racine, ...entetes } });
  const statut = async (...a) => (await appel(...a)).status;

  for (const [chemin, methode] of [['etat'], ['export.csv'], ['collecte'], ['collecte', 'POST'], ['reglages', 'POST'], ['offres', 'POST'], ['motdepasse', 'POST'], ['index?chemin=etat'], ['cron']]) {
    assert.equal(await statut(chemin, methode, methode && {}), 401, chemin);
  }
  assert.equal(await statut('cron', 'GET', undefined, { authorization: 'Bearer cron-test' }), 200);

  // Création : code obligatoire, une seule fois.
  assert.equal(await statut('session', 'PUT', { code: 'faux', motDePasse: 'un-mot-de-passe' }), 403);
  assert.equal(await statut('session', 'PUT', { code: 'code-test', motDePasse: 'court' }), 400);
  const cree = await appel('session', 'PUT', { code: 'code-test', motDePasse: 'un-mot-de-passe' });
  assert.equal(cree.status, 200);
  assert.match(cree.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(await statut('session', 'PUT', { code: 'code-test', motDePasse: 'autre-mot-de-passe' }), 409);

  const cookie = cree.headers.get('set-cookie').split(';')[0];
  const etat = await (await appel('etat', 'GET', undefined, { cookie })).json();
  assert.equal(etat.reglages.cles.francetravailSecret, true);
  assert.equal(await statut('reglages', 'POST', {}, { cookie, origin: 'https://autre.fr' }), 403);

  // Changer le mot de passe ferme les autres sessions.
  assert.equal(await statut('motdepasse', 'POST', { actuel: 'faux', nouveau: 'nouveau-mot-de-passe' }, { cookie }), 400);
  const change = await appel('motdepasse', 'POST', { actuel: 'un-mot-de-passe', nouveau: 'nouveau-mot-de-passe' }, { cookie });
  assert.equal(change.status, 200);
  assert.equal(await statut('etat', 'GET', undefined, { cookie }), 401);
  const cookie2 = change.headers.get('set-cookie').split(';')[0];
  await appel('session', 'DELETE', undefined, { cookie: cookie2 });
  assert.equal(await statut('etat', 'GET', undefined, { cookie: cookie2 }), 401);

  // Essais répétés : bloqués, même avec le bon mot de passe.
  const essais = [];
  for (let i = 0; i < 9; i++) essais.push(await statut('session', 'POST', { motDePasse: 'mauvais-essai' }));
  assert.deepEqual([essais[0], essais.at(-1)], [401, 429]);
  assert.equal(await statut('session', 'POST', { motDePasse: 'nouveau-mot-de-passe' }), 429);
});

test('une seule notification par passage, et aucune au suivant', async () => {
  await requete('delete from abonnements');
  const appareil = createECDH('prime256v1');
  await abonner({ endpoint: 'https://push.exemple/1', keys: { p256dh: appareil.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') } });
  assert.equal(await abonner({ endpoint: 'http://push.exemple/2', keys: {} }), false);
  const envois = () => appels.filter((a) => a.url.host === 'push.exemple').length;
  await collecter();
  assert.equal(envois(), 1);
  await collecter();
  assert.equal(envois(), 1);
  assert.ok((await toutes()).every((o) => !o.aAnnoncer));
  // Appareil disparu : l'abonnement est oublié.
  await requete("update abonnements set adresse = 'https://push.exemple/parti'");
  assert.equal(await envoyer({ titre: 't' }), 0);
  assert.equal((await requete('select 1 from abonnements')).length, 0);
});

test('refus de France Travail : la cause est dite et les autres sources continuent', async () => {
  erreurFT.valeur = 'invalid_scope';
  await collecter();
  const { erreur: refus, fermee } = (await lireValeur('passage')).sources[0];
  erreurFT.valeur = 'invalid_client';
  const [ft] = await tester();
  erreurFT.valeur = null;
  assert.match(refus, /réserve l'accès/);
  assert.equal(fermee, true);
  assert.match(ft.detail, /clé secrète refusés/);
  assert.ok(await offre(/Product builder/));
});

test('La Bonne Boite : sociétés listées, gestes gardés, relecture une fois par semaine', async () => {
  await collecter();
  const reglages = await lireReglages();
  const [a] = (await listerSocietes(reglages)).filter((s) => s.nom === 'FICTIF LOGICIEL');
  assert.equal(a.effectif, '10 à 19 salariés');
  assert.ok(a.km > 5 && a.km < 12);
  await marquerSociete(a.siret, 'retiree');
  const lectures = () => appels.filter((u) => String(u.url ?? u).includes('labonneboite')).length;
  const avant = lectures();
  assert.ok(avant > 0);
  await collecter();
  assert.equal(lectures(), avant);
  await requete("update valeurs set valeur = valeur || '{\"date\":\"2020-01-01T00:00:00Z\"}' where cle = 'societes'");
  await collecter();
  assert.ok(lectures() > avant);
  const apres = await listerSocietes(reglages);
  assert.equal(apres.length, boites.length);
  assert.equal(apres.find((s) => s.siret === a.siret).etat, 'retiree');
});

test('texte des notifications', () => {
  const o = (titre) => ({ id: titre, titre, entreprise: 'Fictive', ville: 'Pessac' });
  assert.deepEqual(composer([o('A')], 5), { titre: 'Nouvelle annonce', texte: 'A, Fictive\nPessac', offre: 'A', nonLues: 5 });
  assert.deepEqual(composer(['A', 'B', 'C', 'D'].map(o), 9), { titre: '4 nouvelles annonces', texte: 'A, Fictive\nB, Fictive\nC, Fictive\net 1 de plus', nonLues: 9 });
});

test('le test des connexions dit ce qui répond', async () => {
  await cles({ adzunaId: '', openai: 'a', claude: 'c' });
  const etats = Object.fromEntries((await tester()).map((x) => [x.nom, x.etat]));
  assert.deepEqual(etats, { 'France Travail': 'ok', 'La bonne alternance': 'ok', Adzuna: 'absent', 'La Bonne Boite': 'ok', 'IA : Gemini gratuit': 'absent', 'IA : Gemini, ta clé': 'absent', 'IA : OpenAI, ta clé': 'ok', 'IA : Claude, ta clé': 'ok', 'Adresses et distances': 'ok', 'Annuaire des entreprises': 'ok' });
});

test('lecture par règles', () => {
  assert.deepEqual(trouverStack('JavaScript, Vue.js, C#, .NET et vue mer').back, ['C#', '.NET']);
  assert.ok(!trouverStack('JavaScript').back.includes('Java'));
  assert.deepEqual(rangerStack({ outils: ['reactjs', 'Truc'] }), { front: ['React'], back: [], outils: ['Truc'] });
  assert.equal(trouverContrat('Développeur', 'Poste en CDI', ''), 'CDI');
  assert.equal(trouverContrat('Alternant développeur', 'CDI possible', 'CDD'), 'Alternance');
  assert.equal(trouverExperience("2 à 5 ans d'expérience"), '2 à 5 ans');
  assert.equal(trouverContact('Écrire à rh@exemple.fr ou 05 00 00 00 00.'), 'rh@exemple.fr · 05 00 00 00 00');
  for (const t of ['Développeur Full Stack', 'Ingénieur IA', 'Product Builder', 'Développeuse web']) assert.ok(semblePertinent(t), t);
  for (const t of ['Business Developer', 'Développeur commercial', 'Développeur foncier', 'Boulanger']) assert.ok(!semblePertinent(t), t);
  assert.ok(Math.abs(distanceKm({ lat: 44.8378, lon: -0.5792 }, { lat: 48.8566, lon: 2.3522 }) - 499) < 5);
});

const sansSource = { francetravailId: '', labonnealternance: '', adzunaId: '' };
const mail = (id, liens) => ({ id, de: 'LinkedIn <jobs-noreply@linkedin.com>', sujet: 'Alerte', date: '2026-12-20T08:00:00Z', corps: `<html><head><style>p{}</style></head><body>${liens.map(([url, titre]) => `<a href="${url}">${titre}</a><p>Labo Fictif · Pessac</p>`).join('')}<a href="https://www.linkedin.com/quitter">Se désabonner</a></body></html>` });

test('les liens des mails sont numérotés, nettoyés et jamais inventés', () => {
  const lu = lireMail(mail('m', [['https://www.linkedin.com/comm/jobs/view/4012345678?trk=a&amp;x=1', 'Product Builder']]).corps);
  assert.deepEqual(lu.liens, [{ url: 'https://www.linkedin.com/comm/jobs/view/4012345678?trk=a&x=1', texte: 'Product Builder' }]);
  assert.match(lu.texte, /Product Builder \[lien 0\]/);
  assert.equal(lienPropre(lu.liens[0].url).lien, 'https://www.linkedin.com/jobs/view/4012345678/');
  assert.equal(lienPropre('javascript:alert(1)').numero, '');
});

test('les mails deviennent des offres sans doublon, complétées par l’annuaire', async () => {
  await cles({ ...sansSource, gemini: 'k' });
  reponseGemini.valeur = (c) => (c.includes('[lien 0]') ? [
    { lien: 0, pertinent: true, titre: 'Product Builder IA', entreprise: 'Labo Fictif', ville: 'Pessac', contrat: 'CDI', experience: '', salaire: '40 k€' },
    { lien: 1, pertinent: false, titre: 'Commercial', entreprise: 'Labo Fictif', ville: 'Pessac', contrat: 'CDI', experience: '', salaire: '' },
  ] : []);
  const lien = (suivi) => [[`https://www.linkedin.com/comm/jobs/view/4012345678?trk=${suivi}`, 'Product Builder IA'], ['https://www.linkedin.com/comm/jobs/view/4099999999', 'Commercial']];
  await deposerMails([mail('m1', lien('a')), mail('m2', lien('b')), mail('m1', lien('a'))]);
  await collecter();
  const l = await toutes();
  assert.deepEqual(l.filter((x) => x.statut === 'ecartee').map((x) => [x.titre, x.motif]), [['Commercial', 'Métier hors cible']]);
  const [o, ...reste] = l.filter((x) => x.statut === 'active');
  assert.equal(reste.length, 0);
  assert.deepEqual([o.titre, o.salaire, o.secteur, o.effectif, o.adresse, o.lu], ['Product Builder IA', '40 k€', 'Programmation informatique', '20 à 49 salariés', '3 RUE FICTIVE 33600 PESSAC', false]);
  assert.deepEqual(o.publications.map((p) => [p.site, p.url, p.partiel]), [['LinkedIn', 'https://www.linkedin.com/jobs/view/4012345678/', true]]);
  assert.deepEqual(await etatMails(), { recus: 2, attente: 0 });
  assert.ok(!appels.some((a) => String(a.url).includes('linkedin')));
});

test('une offre supprimée ne revient pas par un autre mail', async () => {
  await cles(sansSource);
  const liens = [['https://www.linkedin.com/comm/jobs/view/4012345678', 'Développeur full stack']];
  await deposerMails([mail('m1', liens)]);
  await collecter();
  assert.equal((await toutes()).length, 1);
  await changer(/full stack/, { statut: 'supprimee' });
  await deposerMails([mail('m2', liens)]);
  await collecter();
  assert.deepEqual((await toutes()).map((o) => o.statut), ['supprimee']);
});

test('quota IA dépassé : le mail attend le prochain passage', async () => {
  await cles({ ...sansSource, gemini: 'k' });
  reponseGemini.valeur = () => new Response(JSON.stringify({ error: { message: 'quota', details: [{ retryDelay: '3600s' }] } }), { status: 429 });
  await deposerMails([mail('m1', [['https://www.linkedin.com/jobs/view/4012345678', 'Développeur']])]);
  await collecter();
  assert.deepEqual(await etatMails(), { recus: 1, attente: 1 });
});

test('le dépôt des mails exige son jeton', async () => {
  const serveur = createServer(traiter).listen(0);
  try {
    const depot = (jeton, corps) => vraiFetch(`http://localhost:${serveur.address().port}/api/depot`, { method: 'POST', headers: { Authorization: `Bearer ${jeton}` }, body: JSON.stringify(corps) });
    assert.equal((await depot('faux', { ids: ['a'] })).status, 401);
    const jeton = await jetonMails();
    assert.deepEqual(await (await depot(jeton, { mails: [mail('a', [])] })).json(), { recus: 1 });
    assert.deepEqual(await (await depot(jeton, { ids: ['a', 'b'] })).json(), { inconnus: ['b'] });
  } finally { serveur.close(); }
});

test('mails : hors zone ou à l’étranger, l’offre est écartée ; le télétravail reste', async () => {
  await cles({ ...sansSource, gemini: 'k' });
  const villes = ['Pessac (33)', 'Lyon', 'Barcelone', 'France', 'Télétravail'];
  reponseGemini.valeur = (c) => (c.includes('[lien 0]') ? villes.map((ville, i) => ({ lien: i, pertinent: true, titre: `Développeur ${['React', 'PHP', 'Java', 'Python', 'Go'][i]}`, entreprise: `Societe ${i}`, ville, contrat: 'Inconnu', experience: '', salaire: '' })) : []);
  await deposerMails([mail('m1', villes.map((v, i) => [`https://www.linkedin.com/jobs/view/401234567${i}`, v]))]);
  await collecter();
  const l = (await toutes()).sort((a, b) => a.entreprise.localeCompare(b.entreprise));
  assert.deepEqual(l.map((o) => [o.ville, o.statut]), [['Pessac', 'active'], ['Lyon', 'ecartee'], ['Barcelone', 'ecartee'], ['France', 'active'], ['Télétravail', 'active']]);
  assert.equal(l[3].lat, null);
});

test('la même annonce sous deux noms de société est soumise à l’IA', async () => {
  await cles(sansSource);
  const base = { titre: 'Développeur IA - AI Engineer H/F', lieu: 'Pessac', contrat: '', texte: '' };
  await ajouter({ ...base, entreprise: 'Elypse', site: 'Indeed', url: 'https://a.fr/1' });
  await ajouter({ ...base, entreprise: 'Horizon', site: 'Glassdoor', url: 'https://b.fr/1' });
  assert.equal((await toutes()).at(-1).doutes.length, 0);
  const [a, b] = await toutes();
  a.salaire = 'De 33 000 € à 38 000 € par an';
  b.salaire = "33 k € - 38 k € (Estimation de l'employeur)";
  assert.equal(comparer(a, b), 'peut-etre');
});

test('un mail aux offres déjà relevées est rangé sans appeler l’IA', async () => {
  await cles({ ...sansSource, gemini: 'k' });
  const offres = [['1', 'Développeur React', true], ['2', 'Greffier', false]].map(([n, titre, pertinent]) => ({ url: `https://www.linkedin.com/jobs/view/401234567${n}/`, titre, entreprise: 'Labo Fictif', ville: 'Pessac', contrat: '', salaire: '', pertinent }));
  await requete('insert into mails values ($1, $2::jsonb)', ['m1', JSON.stringify({ de: '', date: '2026-12-20T12:00:00.000Z', offres })]);
  await collecter();
  assert.deepEqual((await toutes()).map((o) => [o.titre, o.statut, o.ia]).sort(), [['Développeur React', 'active', true], ['Greffier', 'ecartee', true]]);
  assert.ok(!appels.some((a) => String(a.url).includes('generativelanguage')));
});
