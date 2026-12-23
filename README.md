# Annabelle Alternance

Tableau personnel des annonces de développeur autour de chez soi, protégé par un mot de passe et utilisable sur téléphone.

La même application marche de deux façons :

- **En ligne** : pages et API sur Vercel, base Postgres sur Neon.
- **Sur l'ordinateur** : `npm start`, avec une base Postgres embarquée (PGlite) dans `data/base`.

## Sur l'ordinateur

Il faut Node.js 22 ou plus récent.

```
npm install
npm start
```

La page s'ouvre sur http://localhost:3333 et demande de choisir un mot de passe.

## En ligne

Variables à définir dans le projet Vercel :

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Adresse de la base Postgres |
| `CODE_INSTALLATION` | Code demandé une seule fois, pour créer le mot de passe |
| `CRON_SECRET` | Protège la recherche automatique, 16 caractères au moins |

Les tables se créent toutes seules. La recherche tourne quatre fois par jour (`vercel.json`).

Mot de passe oublié : exécuter `delete from valeurs where cle = 'acces'; delete from sessions;` dans la base, puis en choisir un nouveau avec le code d'installation.

## Clés gratuites à créer

À coller dans l'onglet Réglages. Une seule source suffit pour commencer.

| Service | Où | Ce qu'il apporte |
|---|---|---|
| France Travail | https://francetravail.io : compte, application, API « Offres d'emploi » | Ses offres et celles de ses sites partenaires, tous contrats |
| La bonne alternance | https://api.apprentissage.beta.gouv.fr : compte, jeton de production | Offres d'alternance, partenaires compris |
| Adzuna (facultatif) | https://developer.adzuna.com | Agrégateur, extrait du texte seulement |
| Gemini (IA) | https://aistudio.google.com/apikey | Tri, colonnes, doublons douteux |

Le bouton « Tester les connexions » des Réglages dit ensuite quels services répondent. Les adresses (Géoplateforme) et l'annuaire des entreprises marchent sans clé.

Avec Gemini gratuit, Google peut utiliser les textes envoyés pour améliorer ses produits. Seules les annonces sont envoyées, jamais l'adresse personnelle ni les notes. Pour ne rien envoyer, choisir Ollama dans les réglages.

## Favoris : LinkedIn, Indeed, Glassdoor, HelloWork, Welcome to the Jungle

Pas de collecte automatique directe : ces sites n'ont pas d'accès gratuit prévu pour cela. L'onglet Favoris garde leurs liens de recherche, et d'autres au choix. Sa pastille compte les annonces non lues qui viennent de ces sites. Dans cet onglet, glisser « Garder l'annonce » dans la barre de favoris, puis cliquer dessus quand une annonce est ouverte. Le texte est copié dans le tableau et la même offre trouvée ailleurs est regroupée sur sa ligne.

## Téléphone et notifications

L'application s'installe depuis le navigateur (sur iPhone : Partager, puis « Sur l'écran d'accueil »). Les notifications s'activent dans Réglages, appareil par appareil. Un seul message part par recherche, même pour plusieurs annonces.

La recherche tourne sur le serveur, jamais sur le téléphone. Le téléphone ne peut donc utiliser l'application que si elle est en ligne, car les notifications demandent une adresse en HTTPS.

## Bon à savoir

- Sur l'ordinateur, la recherche se relance toutes les 6 heures (réglable) tant que l'application est ouverte.
- Une annonce supprimée reste en mémoire pour ne pas revenir. Elle se retrouve avec le filtre « Supprimées ».
- L'IA peut se tromper : ses rejets sont visibles avec le filtre « Écartées par l'IA ».
- Les distances sont à vol d'oiseau. Beaucoup d'annonces ne donnent que la ville : le point est alors au centre de la commune, sauf si l'annuaire public des entreprises donne l'adresse.
- La base contient aussi les clés des services : ne pas la partager.

Tests : `npm test`
