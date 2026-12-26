// Remplace le réseau par des réponses fictives au format des vraies API.
const long = (s) => `${s} Nous développons des applications web pour nos clients de Nouvelle-Aquitaine. Vous rejoignez une équipe de huit personnes et participez à la conception, au développement, aux tests et à la mise en production de notre plateforme de gestion.`;
const TEXTE_A = long('Alternance M1/M2. Stack : React, TypeScript, Node.js, PostgreSQL, Docker. Vous intégrerez des LLM. Contact : recrutement@atelier-exemple.fr.');
export const ft = [
  { id: '1A', intitule: 'Développeur full stack en alternance (H/F)', description: TEXTE_A, dateCreation: '2026-12-10T08:00:00Z', lieuTravail: { libelle: '33 - Bordeaux', latitude: 44.8378, longitude: -0.5792 }, entreprise: { nom: 'ATELIER EXEMPLE SAS' }, typeContrat: 'CDD', natureContrat: 'E2', experienceExige: 'D', origineOffre: { origine: '2', urlOrigine: 'https://candidat.francetravail.fr/offres/recherche/detail/1A', partenaires: [{ nom: 'HELLOWORK', url: 'https://www.hellowork.com/1' }] } },
  { id: '1B', intitule: 'Développeur Java', description: long('Java, Spring Boot, Oracle, Angular. 3 ans d\'expérience.'), dateCreation: '2026-12-12T08:00:00Z', lieuTravail: { libelle: '33 - Mérignac', latitude: 44.8386, longitude: -0.6436 }, entreprise: { nom: 'Fictif Aéro' }, typeContrat: 'CDI', experienceExige: 'E', experienceLibelle: '3 ans' },
  { id: '1C', intitule: 'Développeur commercial', description: long('Prospection.'), dateCreation: '2026-12-12T08:00:00Z', lieuTravail: { libelle: '33 - Pessac' }, typeContrat: 'CDI' },
  { id: '1D', intitule: 'Ingénieur IA <img src=x onerror=alert(1)>', description: long('Python, FastAPI, RAG, LangChain, Azure.'), dateCreation: '2026-12-15T08:00:00Z', lieuTravail: { libelle: '33 - Pessac' }, entreprise: { nom: 'Labo Fictif' }, typeContrat: 'CDI' },
];
export const lba = [
  { identifier: { id: 'x', partner_job_id: '77', partner_label: 'Hellowork' }, workplace: { name: 'Atelier Exemple', location: { address: '1 rue Fictive 33000 Bordeaux', geopoint: { type: 'Point', coordinates: [-0.58, 44.84] } } }, apply: { url: 'https://exemple.fr/77', phone: null }, contract: { duration: 24 }, offer: { title: 'Alternance - Développeur Full-Stack F/H', description: `<p>${TEXTE_A}</p>`, publication: { creation: '2026-12-11T08:00:00Z' }, status: 'Active' } },
  { identifier: { id: 'y', partner_job_id: '78', partner_label: 'offres_emploi_lba' }, workplace: { name: 'Studio Test', location: { address: '2 rue Fictive 33120 Arcachon', geopoint: { type: 'Point', coordinates: [-1.167, 44.652] } } }, apply: { url: 'https://exemple.fr/78', phone: '05 00 00 00 00' }, contract: {}, offer: { title: 'Product builder IA', description: long('Next.js, Supabase, Claude, Cursor.'), publication: { creation: '2026-12-01T08:00:00Z' }, status: 'Active' } },
];
export const adzuna = [{ id: 9, title: 'Développeur Java', company: { display_name: 'Fictif Aéro' }, location: { display_name: 'Mérignac, Gironde' }, latitude: 44.84, longitude: -0.64, description: 'Java, Spring...', created: '2026-12-13T08:00:00Z', redirect_url: 'https://www.adzuna.fr/9', contract_type: 'permanent' }];

export const appels = [];
export const boites = [
  { siret: '11111111100011', company_name: 'FICTIF LOGICIEL', city: 'Pessac', postcode: '33600', naf_label: 'Programmation informatique', headcount_min: 10, headcount_max: 19, hiring_potential: 4.2, is_high_potential: true, location: { lat: 44.806, lon: -0.63 } },
  { siret: '22222222200022', company_name: 'EXEMPLE CONSEIL', city: 'Bordeaux', postcode: '33000', naf_label: 'Conseil en systèmes et logiciels informatiques', headcount_min: 0, headcount_max: 0, hiring_potential: 1.1, is_high_potential: false, location: { lat: 44.84, lon: -0.58 } },
];
export const erreurFT = { valeur: null };
export const reponseGemini = { valeur: null };
export const reponsesIA = {}; // openai, claude : consigne => tableau ou Response
const rep = (corps, status = 200) => new Response(status === 204 ? null : JSON.stringify(corps), { status });

globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u);
  appels.push({ url, options: o });
  switch (url.host) {
    case 'authentification-partenaire.francetravail.io':
      if (/labonneboite/.test(o.body?.get?.('scope'))) return rep({ access_token: 'lbb' });
    // l'ancien serveur répond de la même façon
    case 'entreprise.francetravail.fr':
      if (erreurFT.valeur) return rep({ error: erreurFT.valeur }, 400);
      return rep({ access_token: 'jeton' });
    case 'api.francetravail.io':
      if (url.pathname.includes('labonneboite')) return rep({ hits: boites.length, items: boites });
      return rep({ resultats: url.searchParams.get('motsCles') === 'développeur' ? ft : ft.slice(0, 1) }, 206);
    case 'api.apprentissage.beta.gouv.fr': return rep({ jobs: lba, recruiters: [], warnings: [] });
    case 'api.adzuna.com': return rep({ results: adzuna });
    case 'data.geopf.fr': {
      const q = url.searchParams.get('q');
      if (/introuvable|barcelone/i.test(q)) return rep({ features: [] });
      const [lon, lat] = /pessac/i.test(q) ? [-0.63, 44.806] : /lyon/i.test(q) ? [4.83, 45.76] : [-0.6775, 44.8722];
      return rep({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { label: q, score: 0.9, citycode: '33318', city: url.searchParams.get('type') === 'municipality' ? q : 'Ville', postcode: '33000' } }] });
    }
    case 'recherche-entreprises.api.gouv.fr':
      return rep({ results: /Labo Fictif/.test(url.searchParams.get('q')) ? [{ nom_complet: 'LABO FICTIF', nom_raison_sociale: 'LABO FICTIF', siege: { adresse: '3 RUE FICTIVE 33600 PESSAC', libelle_commune: 'PESSAC', latitude: '44.80', longitude: '-0.62' }, matching_etablissements: [], nombre_etablissements_ouverts: 1, activite_principale: '62.01Z', section_activite_principale: 'J', tranche_effectif_salarie: '12' }] : [] });
    case 'generativelanguage.googleapis.com': {
      const consigne = JSON.parse(o.body).contents[0].parts[0].text;
      const valeur = reponseGemini.valeur?.(consigne, o.headers['x-goog-api-key']);
      if (valeur instanceof Response) return valeur;
      return rep({ candidates: [{ content: { parts: [{ text: JSON.stringify(valeur ?? []) }] } }] });
    }
    case 'api.openai.com': {
      if (!o.body) return rep({ id: 'gpt-6-luna' });
      const valeur = reponsesIA.openai?.(JSON.parse(o.body).messages[0].content) ?? [];
      return valeur instanceof Response ? valeur : rep({ choices: [{ message: { content: JSON.stringify({ liste: valeur }) } }] });
    }
    case 'api.anthropic.com': {
      const json = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json' } });
      if (!o.body) return json({ type: 'model', id: 'claude-haiku-5-5' });
      const valeur = reponsesIA.claude?.(JSON.parse(o.body).messages[0].content) ?? [];
      return valeur instanceof Response ? valeur : json({ type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ liste: valeur }) }] });
    }
    case 'push.exemple': return new Response(null, { status: url.pathname === '/parti' ? 410 : 201 });
    default: throw new Error(`Appel réseau inattendu : ${url.host}`);
  }
};
