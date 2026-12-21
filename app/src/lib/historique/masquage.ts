/**
 * Masquage EN CODE des données personnelles AVANT tout envoi à l'IA (décision de l'admin 2, plan §4.3, Loi 25) :
 * courriels, numéros de téléphone, adresses civiques, codes postaux complets (on ne garde que les 3 premiers
 * caractères) et noms de clients (après une étiquette « Client : », « À l'attention de », « M. », « Mme »…).
 * Rien d'autre n'est retiré : les montants, quantités et descriptions de travaux restent intacts. Module PUR.
 *
 * Limite assumée : un nom de client écrit sans étiquette (« Travaux chez Tremblay ») n'est pas reconnu ; le schéma de
 * sortie ne demande jamais de nom, et les pages numérisées partent en images (aucun masquage possible, dit dans les
 * conditions de la fonction).
 */

export interface Masquage { texte: string; masques: { courriels: number; telephones: number; adresses: number; codesPostaux: number; noms: number } }

const COURRIEL = /[\p{L}0-9._%+-]+@[\p{L}0-9.-]+\.[a-z]{2,}/giu;
// Téléphone nord-américain : (418) 555-1234, 418.555.1234, 1-418-555-1234, +1 418 555 1234, poste 22.
const TELEPHONE = /(?<![\d,.])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}(?:\s*(?:poste|p\.|ext\.?|x)\s*\d{1,5})?(?![\d,])/giu;
// Code postal canadien complet : on garde la RTA (3 premiers caractères).
const CODE_POSTAL = /\b([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])[\s-]?\d[ABCEGHJ-NPRSTV-Z]\d\b/giu;
/** Insensible à la casse lettre par lettre (le reste du motif, lui, distingue les majuscules : \\p{Lu}). */
const ci = (motif: string) => motif.replace(/\p{L}/gu, (c) => (c.toLowerCase() === c.toUpperCase() ? c : `[${c.toLowerCase()}${c.toUpperCase()}]`));
const TYPES_VOIE = [
  "rue", "avenue", "av\\.?", "ave\\.?", "boulevard", "boul\\.?", "bd", "chemin", "ch\\.", "route", "rte", "rang", "place", "montée", "montee",
  "côte", "cote", "croissant", "terrasse", "allée", "allee", "impasse", "promenade", "carré", "carre", "street", "st\\.?",
  "road", "rd\\.?", "drive", "dr\\.?", "autoroute", "voie", "sentier", "cercle", "parc",
].map(ci).join("|");
// Adresse civique : numéro (avec unité « 12-345 », « 345A ») suivi d'un type de voie et de son nom (jusqu'à 5 mots, arrêt à
// la virgule : la ville qui suit est gardée).
const ADRESSE = new RegExp(
  `(?<![\\d$.,])\\b\\d{1,6}[A-Za-z]?(?:[-–]\\d{1,5})?,?\\s+(?:${TYPES_VOIE})(?=[\\s,.])(?:\\s+(?:de |du |des |d'|la |le |l')?[\\p{Lu}0-9][\\p{L}'’.-]*){0,5}(?:[\\s,]+(?:${ci("app")}\\.?|${ci("appartement")}|${ci("unité")}|${ci("bureau")}|${ci("suite")}|#)\\s*\\w{1,6})?`,
  "gu",
);
// Nom après une étiquette : 1 à 3 mots à majuscule (les PDF lus en code n'ont pas de fins de ligne fiables).
const MOT_NOM = "(?:\\p{Lu}[\\p{L}'’.-]*|et|&)";
const NOM = new RegExp(`^${MOT_NOM}(?:\\s+${MOT_NOM}){0,2}`, "u");
const ETIQUETTE = /(?:(?:nom du client|nom|cliente?|propriétaire|proprietaire|destinataire|demandeur|facturé à|facture a|bill to|customer|sold to)\s*[:：]|(?:à l'attention de|a l'attention de|préparée? pour|prepare pour|soumise? à)(?:\s*[:：])?|attention\s*:|att\.?\s*:|pour\s*:)\s*/giu;
const CIVILITE = new RegExp(`\\b(M\\.|Mme|Mlle|Monsieur|Madame|Mr\\.?|Mrs\\.?|Ms\\.?)\\s+(${MOT_NOM}(?:\\s+${MOT_NOM}){0,2})`, "gu");
const GENERIQUE = /^(résidentiel|residentiel|commercial|particulier|n\/a)$/i;

/** Remplace le nom (mots à majuscule) qui suit chaque étiquette ; l'étiquette elle-même est gardée. */
function masquerNomsEtiquetes(t: string, compter: () => void): string {
  let sortie = "";
  let i = 0;
  for (const m of t.matchAll(ETIQUETTE)) {
    const fin = m.index! + m[0].length;
    if (fin < i) continue;
    const nom = NOM.exec(t.slice(fin))?.[0];
    if (!nom || GENERIQUE.test(nom)) continue;
    compter();
    sortie += t.slice(i, fin) + "[client]";
    i = fin + nom.length;
  }
  return sortie + t.slice(i);
}

/** Masque les données personnelles d'un texte (voir l'en-tête). Idempotent. */
export function masquerDonneesPersonnelles(entree: string): Masquage {
  const m: Masquage["masques"] = { courriels: 0, telephones: 0, adresses: 0, codesPostaux: 0, noms: 0 };
  let t = entree.replace(COURRIEL, () => (m.courriels++, "[courriel]"));
  t = t.replace(TELEPHONE, () => (m.telephones++, "[téléphone]"));
  t = t.replace(CODE_POSTAL, (_x, rta: string) => (m.codesPostaux++, rta.toUpperCase()));
  t = t.replace(ADRESSE, () => (m.adresses++, "[adresse]"));
  t = masquerNomsEtiquetes(t, () => m.noms++);
  t = t.replace(CIVILITE, (_x, civ: string) => (m.noms++, `${civ} [nom]`));
  return { texte: t, masques: m };
}
