// Repérage d'une même offre publiée plusieurs fois.
import { cleEntreprise, inclusion, jaccard, motsTitre } from './texte.js';
import { distanceKm } from './geo.js';

const texteLong = (o) => o.publications.reduce((m, p) => (p.texte.length > m.length ? p.texte : m), '');
const partiel = (o) => o.publications.every((p) => p.partiel);

/** 'oui' : même offre. 'peut-etre' : à faire trancher par l'IA. 'non' : offres différentes. */
export function comparer(a, b) {
  if (a.pasDoublonDe?.includes(b.id) || b.pasDoublonDe?.includes(a.id)) return 'non';
  if (a.contrat && b.contrat && a.contrat !== b.contrat) return 'non';
  const km = distanceKm(a, b);
  if (km !== null && km > 25) return 'non';

  const ea = cleEntreprise(a.entreprise);
  const eb = cleEntreprise(b.entreprise);
  const memeSociete = ea && eb && (ea === eb || (Math.min(ea.length, eb.length) >= 5 && (ea.startsWith(eb) || eb.startsWith(ea))));
  const titre = jaccard(motsTitre(a.titre), motsTitre(b.titre));
  if (!memeSociete && titre < 0.3) return 'non';
  const texte = inclusion(texteLong(a), texteLong(b));

  if (memeSociete) {
    if (texte !== null && texte >= 0.7 && titre >= 0.5) return 'oui';
    if (titre === 1 && (texte === null || texte >= 0.4)) return 'oui';
    // Un extrait n'est pas toujours tiré du même passage : on ne conclut pas sur le texte.
    if (titre === 1 || titre >= 0.5) return 'peut-etre';
    return texte !== null && texte >= 0.7 ? 'peut-etre' : 'non';
  }
  // Même annonce relayée sous un autre nom : intitulé identique, et long ou au même salaire.
  const chiffres = (o) => (String(o.salaire ?? '').replace(/(\d)[\s.]?000\b/g, '$1').match(/\d+/g) ?? []).join('-');
  if (titre === 1 && km !== null && texte === null && (motsTitre(a.titre).size >= 5 || (chiffres(a) && chiffres(a) === chiffres(b)))) return 'peut-etre';
  // Société différente ou masquée (cabinet, site relais) : seul un texte quasi identique compte.
  if (texte !== null && texte >= 0.8 && titre >= 0.5) return ea && eb ? 'peut-etre' : 'oui';
  if (texte !== null && texte >= 0.6 && titre >= 0.3 && !(partiel(a) && partiel(b))) return 'peut-etre';
  return 'non';
}

const RANG = { supprimee: 2, active: 1, ecartee: 0 };

/** Fusionne b dans a. Une offre supprimée le reste, quel que soit le site qui la republie. */
export function fusionner(a, b) {
  for (const p of b.publications) {
    if (!a.publications.some((x) => x.cle === p.cle)) a.publications.push(p);
  }
  for (const c of ['entreprise', 'adresse', 'ville', 'contrat', 'experience', 'salaire', 'secteur', 'effectif', 'contact', 'note']) if (!a[c]) a[c] = b[c] ?? '';
  if (!Number.isFinite(a.lat) && Number.isFinite(b.lat)) Object.assign(a, { lat: b.lat, lon: b.lon });
  for (const c of ['front', 'back', 'outils']) a[c] = [...new Set([...a[c], ...b[c]])];
  if (RANG[b.statut] > RANG[a.statut]) a.statut = b.statut;
  a.lu = a.lu || b.lu;
  a.favori = Boolean(a.favori || b.favori);
  a.pasDoublonDe = [...new Set([...(a.pasDoublonDe ?? []), ...(b.pasDoublonDe ?? [])])];
  if (b.publieeLe && (!a.publieeLe || b.publieeLe < a.publieeLe)) a.publieeLe = b.publieeLe;
  return a;
}
