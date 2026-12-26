# Annabelle Alternance

**Français** · [English](README.en.md)

Les annonces de développeur autour de chez soi, réunies dans un seul tableau, pour repérer les entreprises à contacter pour une alternance.

L'application interroge plusieurs sources d'offres, regroupe les doublons, remplit les colonnes (société, adresse, stack, expérience, contact) et prévient quand une annonce arrive. Elle est faite pour une seule personne, protégée par un mot de passe, et fonctionne avec des services gratuits.

![Le tableau des annonces sur ordinateur, avec des données fictives](docs/ordinateur.jpg)

<img src="docs/telephone.jpg" alt="Les annonces en fiches sur téléphone, avec des données fictives" width="260">

*Captures réalisées avec des annonces fictives.*

## Fonctions

- **Tableau** : société et adresse, poste, contrat, frontend, backend, autres outils, expérience, contact, sites de publication, date et distance.
- **Recherche** : barre de recherche, contrat et distance, puis une recherche avancée (stack, expérience, lecture, site, annonces supprimées ou écartées, contact).
- **Sociétés à contacter** : les entreprises qui recrutent souvent des développeurs autour de soi, même sans annonce, à marquer comme contactées ou à retirer.
- **Carte et statistiques** : elles suivent les mêmes filtres que le tableau.
- **Doublons** : une offre publiée sur plusieurs sites garde une seule ligne.
- **Suppression durable** : une annonce supprimée ne revient pas à la recherche suivante.
- **Texte archivé** : le texte de l'annonce reste lisible après son retrait du site, en entier ou en extrait selon la source.
- **Offres reçues par mail** : un script Gmail envoie les alertes d'un seul libellé. L'IA en tire le poste, la société, la ville et le lien.
- **Fiche à compléter** : il suffit de coller le texte de l'annonce pour remplir le contrat, le salaire, la stack et le contact.
- **Annuaire des entreprises** : adresse, secteur et taille de la société, quand son nom correspond exactement.
- **Favoris** : une étoile garde les annonces préférées dans leur onglet.
- **Sites sans collecte automatique** : dans les Réglages, un bouton de navigateur copie l'annonce ouverte dans le tableau.
- **Téléphone** : application installable, avec notifications push.
- **Export** : fichier CSV pour Excel ou Numbers.

## Démarrer sur son ordinateur

Il faut [Node.js](https://nodejs.org) 22 ou plus récent.

```bash
git clone https://github.com/Annabelle-m/Annabelle-alternance.git
cd Annabelle-alternance
npm install
npm start
```

La page s'ouvre sur http://localhost:3333 et demande de choisir un mot de passe. La base de données est créée dans `data/base`, sans rien installer d'autre.

Il reste à ajouter au moins une source d'annonces dans l'onglet **Réglages**, puis à cliquer sur **Chercher maintenant**.

## Clés gratuites

Les clés se collent dans l'onglet Réglages. Elles sont gardées dans la base de données, jamais dans le code.

| Service | Ce qu'il apporte | Où créer la clé |
|---|---|---|
| Adzuna | Un agrégateur d'annonces, avec un extrait du texte seulement | [developer.adzuna.com](https://developer.adzuna.com) |
| La bonne alternance | Des offres d'alternance | [api.apprentissage.beta.gouv.fr](https://api.apprentissage.beta.gouv.fr) : un jeton de production |
| France Travail, La Bonne Boite | Des sociétés à contacter, sans annonce | [francetravail.io](https://francetravail.io) : une application, avec l'API « La Bonne Boite » |
| France Travail, Offres d'emploi | Ses offres et celles de ses partenaires | Accès restreint, demande avec un SIRET sur [francetravail.io](https://francetravail.io) |
| Gemini, facultatif | Le tri par IA, les colonnes et les doublons douteux | [Google AI Studio](https://aistudio.google.com/apikey) |
| Gemini, OpenAI ou Claude, clé personnelle facultative | Le relais quand Gemini gratuit est épuisé. **Peut être facturé** par le service | [Google AI Studio](https://aistudio.google.com/apikey), [OpenAI](https://platform.openai.com/api-keys), [Claude](https://platform.claude.com/settings/keys) |

Sans clé personnelle, l'application attend le passage suivant et ne dépense rien. Chez Google, la limite est commune à toutes les clés d'un même projet : la clé personnelle doit venir d'un autre projet.

**Tester les connexions**, dans les Réglages, indique quels services répondent et pourquoi un accès est refusé. Les adresses (Géoplateforme) et l'annuaire des entreprises fonctionnent sans clé.

## Mettre en ligne

L'application est prévue pour [Vercel](https://vercel.com), avec une base Postgres, par exemple chez [Neon](https://neon.com).

1. Créer une base Postgres et copier son adresse de connexion.
2. Importer le dépôt dans Vercel et définir ces variables :

   | Variable | Rôle |
   |---|---|
   | `DATABASE_URL` | Adresse de la base Postgres |
   | `CODE_INSTALLATION` | Code demandé une seule fois, pour créer le mot de passe |
   | `CRON_SECRET` | Protège la recherche automatique, 16 caractères au moins |

3. Déployer, ouvrir le site, puis créer le mot de passe avec le code d'installation.

Les tables se créent toutes seules. La recherche tourne quatre fois par jour, à 5 h, 10 h, 15 h et 20 h UTC (`vercel.json`).

**Mot de passe oublié :** exécuter cette commande dans la base, puis en choisir un nouveau avec le code d'installation.

```sql
delete from valeurs where cle = 'acces';
delete from sessions;
```

## Comment ça marche

1. **Collecte** : chaque source est interrogée autour de l'adresse, dans le rayon choisi.
2. **Premier tri** : des règles simples gardent les intitulés de développeur, d'IA et de produit.
3. **Lecture** : la stack, le contrat, l'expérience et le contact sont extraits du texte.
4. **Doublons** : société, intitulé, lieu et texte sont comparés.
5. **IA** : si elle est configurée, elle relit les annonces, complète les colonnes et tranche les doublons douteux.
6. **Notification** : un seul message part, même pour plusieurs nouvelles annonces.

```
api/           point d'entrée sur Vercel
server.js      serveur local
src/           collecte, doublons, IA, accès, notifications
src/sources/   une source d'annonces par fichier
public/        interface en HTML, CSS et JavaScript, sans framework
test/          tests, avec un faux réseau
```

Base : Postgres en ligne, [PGlite](https://pglite.dev) en local. Carte : [Leaflet](https://leafletjs.com) et OpenStreetMap.

```bash
npm test
```

## Limites

- France Travail n'ouvre plus librement ses offres d'emploi. Sa [fiche publique](https://www.data.gouv.fr/dataservices/api-offres-demploi) indique que les particuliers n'y ont pas droit. La source reste dans le code pour qui obtient l'accès.
- La Bonne Boite ne donne ni nom ni adresse de contact : chaque société a un lien pour les chercher.
- LinkedIn, Indeed, Glassdoor, HelloWork et Welcome to the Jungle ne sont pas parcourus automatiquement : l'onglet Réglages garde les liens de recherche et permet d'enregistrer une annonce à la fois.
- L'IA trie les annonces collectées, mais ne cherche pas elle-même sur le web. Elle peut se tromper : ses rejets restent visibles dans la recherche avancée, sous « Écartées par le tri ».
- Les distances sont à vol d'oiseau. Si l'annonce ne donne que la ville, le point est placé au centre de la commune, sauf si l'annuaire des entreprises fournit l'adresse.
- En local, la recherche tourne toutes les 6 heures (réglable), et seulement quand l'application est ouverte.
- Les notifications sur téléphone demandent la version en ligne. Sur iPhone, il faut d'abord ajouter l'application à l'écran d'accueil.

## Données personnelles

- Le script Gmail ne lit que le libellé « annabelle-alternance ». Une fois lu, le contenu d'un mail est effacé de la base : seul son identifiant reste. Les liens ne sont jamais ouverts.
- La base contient les clés des services : elle ne doit pas être partagée.
- Avec Gemini gratuit, Google peut utiliser les textes reçus pour améliorer ses produits. Avec une clé personnelle, les mêmes textes partent aussi chez le service choisi. Seuls les annonces et les mails de ce libellé sont envoyés, jamais l'adresse personnelle ni les notes.
- En local, [Ollama](https://ollama.com) permet de garder l'analyse par IA sur l'ordinateur.
