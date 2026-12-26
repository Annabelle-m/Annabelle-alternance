// Lecture d'une annonce par règles : fonctionne sans clé IA, l'IA affine ensuite.
import { sansAccent } from './texte.js';

// [nom affiché, catégorie, expression]
const STACK = [
  ['React', 'front', /\breact(?:\.?js)?\b(?![ -]?native)/i],
  ['Next.js', 'front', /\bnext\.?js\b/i],
  ['Vue.js', 'front', /\bvue(?:\.?js| ?[23])\b/i],
  ['Nuxt', 'front', /\bnuxt(?:\.?js)?\b/i],
  ['Angular', 'front', /\bangular(?:js)?\b/i],
  ['Svelte', 'front', /\bsvelte(?:kit)?\b/i],
  ['TypeScript', 'front', /\btypescript\b/i],
  ['JavaScript', 'front', /\bjavascript\b|\bES6\b/i],
  ['HTML/CSS', 'front', /\bhtml ?5?\b|\bcss ?3?\b/i],
  ['Tailwind', 'front', /\btailwind(?:css| css)?\b/i],
  ['Sass', 'front', /\bs[ac]ss\b/i],
  ['Bootstrap', 'front', /\bbootstrap\b/i],
  ['jQuery', 'front', /\bjquery\b/i],
  ['React Native', 'front', /\breact[ -]?native\b/i],
  ['Flutter', 'front', /\bflutter\b/i],
  ['Node.js', 'back', /\bnode(?:\.?js)?\b/i],
  ['Express', 'back', /\bexpress\.?js\b|\bnode(?:\.?js)? ?[/,+&] ?express\b/i],
  ['NestJS', 'back', /\bnest\.?js\b/i],
  ['PHP', 'back', /\bphp ?\d?\b/i],
  ['Symfony', 'back', /\bsymfony\b/i],
  ['Laravel', 'back', /\blaravel\b/i],
  ['Python', 'back', /\bpython\b/i],
  ['Django', 'back', /\bdjango\b/i],
  ['FastAPI', 'back', /\bfast ?api\b/i],
  ['Flask', 'back', /\bflask\b/i],
  ['Java', 'back', /\bjava\b(?! ?script)|\bj2ee\b|\bjee\b/i],
  ['Spring', 'back', /\bspring(?: ?boot)?\b/i],
  ['Kotlin', 'back', /\bkotlin\b/i],
  ['C#', 'back', /\bc#/i],
  ['.NET', 'back', /(?:^|[^a-z0-9])(?:asp)?\.net\b/i],
  ['C++', 'back', /\bc\+\+/i],
  ['Go', 'back', /\bgolang\b|\b[Gg]o ?lang\b/],
  ['Rust', 'back', /\brust\b/i],
  ['Ruby on Rails', 'back', /\bruby\b/i],
  ['SQL', 'back', /\bsql\b/i],
  ['PostgreSQL', 'back', /\bpostgres(?:ql|sql)?\b/i],
  ['MySQL', 'back', /\bmysql\b|\bmariadb\b/i],
  ['MongoDB', 'back', /\bmongo(?: ?db)?\b/i],
  ['Redis', 'back', /\bredis\b/i],
  ['Oracle', 'back', /\boracle\b|\bpl\/sql\b/i],
  ['GraphQL', 'back', /\bgraphql\b/i],
  ['API REST', 'back', /\bapis? rest(?:ful)?\b|\brest(?:ful)? apis?\b|\brestful\b/i],
  ['Supabase', 'back', /\bsupabase\b/i],
  ['Docker', 'outils', /\bdocker\b/i],
  ['Kubernetes', 'outils', /\bkubernetes\b|\bk8s\b/i],
  ['AWS', 'outils', /\baws\b/i],
  ['Azure', 'outils', /\bazure\b/i],
  ['Google Cloud', 'outils', /\bgcp\b|\bgoogle cloud\b/i],
  ['Git', 'outils', /\bgit\b/i],
  ['GitHub', 'outils', /\bgithub\b/i],
  ['GitLab', 'outils', /\bgitlab\b/i],
  ['CI/CD', 'outils', /\bci ?\/ ?cd\b|\bjenkins\b/i],
  ['Terraform', 'outils', /\bterraform\b/i],
  ['Linux', 'outils', /\blinux\b/i],
  ['Figma', 'outils', /\bfigma\b/i],
  ['Jira', 'outils', /\bjira\b/i],
  ['WordPress', 'outils', /\bwordpress\b/i],
  ['Agile/Scrum', 'outils', /\bscrum\b|\bagiles?\b/i],
  ['LLM', 'outils', /\bllms?\b|\blarge language models?\b/i],
  ['RAG', 'outils', /\bRAG\b/],
  ['Agents IA', 'outils', /\bagents? (?:ia|ai|intelligents?)\b|\bai agents?\b/i],
  ['LangChain', 'outils', /\blang(?:chain|graph)\b/i],
  ['OpenAI', 'outils', /\bopenai\b|\bgpt(?:-\d)?\b/i],
  ['Claude', 'outils', /\bclaude(?: code)?\b|\banthropic\b/i],
  ['Cursor', 'outils', /\bCursor\b/],
  ['Copilot', 'outils', /\bcopilot\b/i],
  ['Mistral', 'outils', /\bmistral\b/i],
  ['Hugging Face', 'outils', /\bhugging ?face\b/i],
  ['PyTorch', 'outils', /\bpytorch\b/i],
  ['TensorFlow', 'outils', /\btensorflow\b/i],
  ['n8n', 'outils', /\bn8n\b/i],
  ['Make/Zapier', 'outils', /\bzapier\b|\bmake\.com\b/i],
  ['Power BI', 'outils', /\bpower ?bi\b/i],
];

export function trouverStack(texte) {
  const s = { front: [], back: [], outils: [] };
  for (const [nom, cat, re] of STACK) if (re.test(texte)) s[cat].push(nom);
  return s;
}

/** Range les noms rendus par l'IA sous un libellé unique, pour des stats justes. */
export function rangerStack({ front = [], back = [], outils = [] }) {
  const s = { front: new Set(), back: new Set(), outils: new Set() };
  for (const [cat, noms] of Object.entries({ front, back, outils })) {
    for (const brut of Array.isArray(noms) ? noms : []) {
      const nom = String(brut).trim().slice(0, 40);
      if (!nom) continue;
      const connus = STACK.filter(([, , re]) => re.test(nom));
      if (connus.length) for (const [n, c] of connus) s[c].add(n);
      else s[cat].add(nom);
    }
  }
  return { front: [...s.front], back: [...s.back], outils: [...s.outils] };
}

export const CONTRATS = ['Alternance', 'Stage', 'CDI', 'CDD', 'Autre'];

export function trouverContrat(titre, texte, indice = '') {
  const lire = (t) => {
    const x = sansAccent(t);
    if (/\balternan(ce|t|te)\b|\bapprenti(e|ssage)?\b|professionnalisation|apprenticeship/.test(x)) return 'Alternance';
    if (/\bstage\b|\bstagiaire\b|\bintern(ship)?\b/.test(x)) return 'Stage';
    if (/\bcdi\b|duree indeterminee|\bpermanent\b/.test(x)) return 'CDI';
    if (/\bcdd\b|duree determinee/.test(x)) return 'CDD';
    if (/\bfreelance\b|\binterim\b|\bmis\b|\blib\b/.test(x)) return 'Autre';
    return '';
  };
  return lire(titre) || lire(indice) || lire(String(texte).slice(0, 1500)) || lire(texte);
}

export function trouverExperience(texte) {
  const x = String(texte);
  if (/d[ée]butant(?:\(?e?s?\)?)? accept|sans exp[ée]rience|premi[èe]re exp[ée]rience (?:n'est pas|souhait)/i.test(x)) return 'Débutant accepté';
  const plage = x.match(/(\d{1,2}) ?(?:à|a|-|et) ?(\d{1,2}) ?ans? (?:minimum )?(?:d['’ ]|en )?exp/i);
  if (plage) return `${plage[1]} à ${plage[2]} ans`;
  const seuil = x.match(/(\d{1,2}) ?ans? (?:minimum |min\.? )?(?:d['’ ]?)exp/i) || x.match(/exp[ée]rience[^.\n]{0,40}?(\d{1,2}) ?ans?\b/i);
  return seuil ? `${seuil[1]} an${Number(seuil[1]) > 1 ? 's' : ''}` : '';
}

export function trouverContact(texte) {
  const mail = String(texte).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  const tel = String(texte).match(/(?:\+33 ?[1-9]|\b0[1-9])(?:[ .-]?\d{2}){4}\b/);
  return [mail?.[0].replace(/\.$/, ''), tel?.[0]].filter(Boolean).join(' · ');
}

const METIER = /develop+(?:eur|euse|er)|\bdev\b|devops|full[\s-]*stack|front[\s-]*end|back[\s-]*end|\bia\b|\bai\b|intelligence artificielle|machine learning|\bml\b|\bllm\b|data scien|data engineer|ingenieure?[^,]{0,25}(?:logiciel|web|donnees)|software|programmeu|product (?:builder|engineer|maker)|\bbuilder\b|(?:no|low)[\s-]?code|informatique|concepteur[^,]{0,20}(?:logiciel|application)|\b(?:java|php|python|react|angular|symfony|node)\b/;
const HORS = /business develop|developpeu(?:r|se)[^,]{0,12}(?:commercia|affaire|foncier|immobilier|territor|economique|clientele)|commercial|foncier|vendeu|formateur|professeur|enseignant|comptable|technicien[^,]{0,12}(?:support|maintenance|reseau)|helpdesk/;

/** Premier tri sur l'intitulé : true, false. L'IA reprend ensuite les annonces gardées. */
export function semblePertinent(titre) {
  const t = sansAccent(titre);
  return METIER.test(t) && !HORS.test(t);
}
