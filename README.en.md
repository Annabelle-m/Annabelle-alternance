# Annabelle Alternance

[Français](README.md) · **English**

Developer job ads near home, gathered in a single table, to spot companies worth contacting for an *alternance* (a French work-study contract).

The app queries several job sources, merges duplicates, fills in the columns (company, address, stack, experience, contact) and sends an alert when a new ad comes in. It is built for one person, protected by a password, and runs on free services. The interface is in French.

![The job table on a computer, with made-up data](docs/ordinateur.jpg)

<img src="docs/telephone.jpg" alt="Job ads shown as cards on a phone, with made-up data" width="260">

*Screenshots use made-up ads.*

## Features

- **Table**: company and address, position, contract, front end, back end, other tools, experience, contact, publishing sites, date and distance.
- **Search**: a search bar, contract and distance, plus an advanced search (stack, experience, read status, site, deleted or rejected ads, contact).
- **Companies to contact**: firms that often hire developers nearby, even without an ad, to mark as contacted or remove.
- **Map and statistics**: both follow the same filters as the table.
- **Duplicates**: an ad published on several sites keeps a single row.
- **Lasting deletion**: a deleted ad does not come back with the next search.
- **Archived text**: the ad's text stays readable after the site removes it, in full or as an excerpt depending on the source.
- **Ads received by email**: a Gmail script sends the alerts of a single label. The AI extracts the position, company, town and link.
- **Completing an ad**: pasting its text fills in the contract, salary, stack and contact.
- **Company directory**: address, sector and size of the company, when its name matches exactly.
- **Favourites**: a star keeps preferred ads in their own tab.
- **Sites without automatic crawling**: in the settings, a browser button copies the open ad into the table.
- **Phone**: installable app with push notifications.
- **Export**: CSV file for Excel or Numbers.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or later.

```bash
git clone https://github.com/Annabelle-m/Annabelle-alternance.git
cd Annabelle-alternance
npm install
npm start
```

The page opens at http://localhost:3333 and asks you to choose a password. The database is created in `data/base`, with nothing else to install.

Then add at least one job source in the **Réglages** (settings) tab and click **Chercher maintenant** (search now).

## Free API keys

Paste the keys in the Réglages tab. They are stored in the database, never in the code.

| Service | What it provides | Where to get the key |
|---|---|---|
| Adzuna | A job ad aggregator, with only an excerpt of the text | [developer.adzuna.com](https://developer.adzuna.com) |
| La bonne alternance | Work-study ads | [api.apprentissage.beta.gouv.fr](https://api.apprentissage.beta.gouv.fr): a production token |
| France Travail, La Bonne Boite | Companies to contact, without ads | [francetravail.io](https://francetravail.io): an application with the "La Bonne Boite" API |
| France Travail, Offres d'emploi | Its own ads and its partners' ads | Restricted access, requested with a SIRET (French business number) on [francetravail.io](https://francetravail.io) |
| Gemini, optional | AI sorting, column filling and unclear duplicates | [Google AI Studio](https://aistudio.google.com/apikey) |
| Gemini, OpenAI or Claude, optional personal key | Takes over when free Gemini runs out. **The service may bill it** | [Google AI Studio](https://aistudio.google.com/apikey), [OpenAI](https://platform.openai.com/api-keys), [Claude](https://platform.claude.com/settings/keys) |

Without a personal key, the app waits for the next run and spends nothing. Google shares its limit between all keys of a project, so the personal key must come from another project.

**Tester les connexions** (test connections), in the settings, shows which services respond and why access is refused. Address lookup (Géoplateforme) and the French company directory work without a key.

## Deploy it

The app is designed for [Vercel](https://vercel.com) with a Postgres database, for example on [Neon](https://neon.com).

1. Create a Postgres database and copy its connection string.
2. Import the repository into Vercel and set these variables:

   | Variable | Purpose |
   |---|---|
   | `DATABASE_URL` | Postgres connection string |
   | `CODE_INSTALLATION` | Code asked for once, to create the password |
   | `CRON_SECRET` | Protects the scheduled search, at least 16 characters |

3. Deploy, open the site, then create the password with the installation code.

Tables are created automatically. The search runs four times a day, at 5:00, 10:00, 15:00 and 20:00 UTC (`vercel.json`).

**Forgotten password:** run this in the database, then choose a new one with the installation code.

```sql
delete from valeurs where cle = 'acces';
delete from sessions;
```

## How it works

1. **Collection**: each source is queried around the address, within the chosen radius.
2. **First sorting**: simple rules keep developer, AI and product job titles.
3. **Reading**: stack, contract, experience and contact are extracted from the text.
4. **Duplicates**: company, title, location and text are compared.
5. **AI**: if configured, it rereads the ads, completes the columns and settles unclear duplicates.
6. **Notification**: a single message is sent, even for several new ads.

```
api/           entry point on Vercel
server.js      local server
src/           collection, duplicates, AI, access, notifications
src/sources/   one job source per file
public/        interface in HTML, CSS and JavaScript, no framework
test/          tests, with a fake network
```

Database: Postgres online, [PGlite](https://pglite.dev) locally. Map: [Leaflet](https://leafletjs.com) and OpenStreetMap.

```bash
npm test
```

## Limits

- France Travail no longer offers open access to its job ads. Its [public page](https://www.data.gouv.fr/dataservices/api-offres-demploi) says individuals are not eligible. The source stays in the code for anyone who is granted access.
- La Bonne Boite provides no contact name or address: each company has a link to look them up.
- LinkedIn, Indeed, Glassdoor, HelloWork and Welcome to the Jungle are not crawled automatically: the Réglages (settings) tab keeps the search links and lets you save one ad at a time.
- The AI sorts the collected ads but does not search the web itself. It can be wrong: the ads it rejects stay visible in the advanced search, under "Écartées par le tri".
- Distances are as the crow flies. If an ad only gives a town, the point is placed at the town's centre, unless the company directory provides the address.
- Locally, the search runs every 6 hours (adjustable), and only while the app is open.
- Phone notifications need the online version. On iPhone, add the app to the home screen first.

## Personal data

- The Gmail script only reads the "annabelle-alternance" label. Once read, an email's content is erased from the database: only its identifier remains. Links are never opened.
- The database holds the service keys, so it must not be shared.
- With the free Gemini tier, Google may use the texts it receives to improve its products. With a personal key, the same texts also go to the chosen service. Only the ads and the emails of this label are sent, never the personal address or notes.
- Locally, [Ollama](https://ollama.com) keeps the AI analysis on the computer.
