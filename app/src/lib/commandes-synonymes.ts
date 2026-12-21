/**
 * Palette ⌘K (L3-07) — synonymes des commandes, module PUR. Un mot tapé qui est un synonyme trouve aussi les commandes
 * qui contiennent le terme du CRM : « devis » ou « estimé » trouvent « Nouvelle soumission », « agenda » trouve
 * « Planification ». Le résultat montre toujours le vrai nom (on n'ajoute rien au libellé).
 * Clés et synonymes en texte simplifié (sans accents, minuscules : voir `simplifier`).
 */
import { simplifier } from "@/lib/recherche/normaliser";

/** Terme présent dans les libellés du CRM → mots que les gens tapent à sa place. */
export const SYNONYMES: Readonly<Record<string, readonly string[]>> = {
  soumission: ["devis", "estime", "estimes", "estimation", "estimations", "quote", "quotes", "cotation", "prix"],
  projet: ["chantier", "chantiers", "job", "jobs", "contrat", "contrats", "travaux"],
  planification: ["agenda", "calendrier", "horaire", "cedule"],
  "rendez-vous": ["rdv", "rencontre", "visite"],
  fichiers: ["documents", "document", "docs", "photos", "photo"],
  partenaires: ["reseau", "referencement"],
  messages: ["texto", "textos", "sms", "courriels", "inbox"],
  recus: ["recu", "receipt", "ticket", "facture d'achat"],
  pointage: ["punch", "heures", "temps", "feuille de temps"],
  tache: ["todo", "todos", "a faire", "rappel"],
  lead: ["prospect", "prospects", "demande", "demandes"],
  depense: ["achat", "achats"],
};

/** Longueur minimale d'un début de synonyme reconnu (« dev » → devis ; « d » ne trouve rien de plus). */
const MIN_PREFIXE = 3;

/**
 * Termes équivalents à un mot tapé (simplifié) : le mot lui-même, puis le terme du CRM de chaque synonyme qui commence
 * par ce mot (au moins 3 lettres). « devis » → ["devis", "soumission"] ; « rdv » → ["rdv", "rendez-vous"].
 */
export function termesEquivalents(mot: string): string[] {
  const m = simplifier(mot);
  if (!m) return [];
  const out = [m];
  if (m.length < MIN_PREFIXE) return out;
  for (const [terme, syns] of Object.entries(SYNONYMES)) {
    if (syns.some((s) => s.startsWith(m)) && !out.includes(terme)) out.push(terme);
  }
  return out;
}

/**
 * Le texte (type + libellé d'une commande) contient-il chaque mot tapé, ou un de ses équivalents ? Sans accents,
 * par sous-chaîne : « creer devis » et « nouv devis » trouvent « Créer · Nouvelle soumission ».
 */
export function correspondAvecSynonymes(texte: string, q: string): boolean {
  const s = simplifier(texte);
  const mots = simplifier(q).split(" ").filter(Boolean);
  return mots.every((m) => termesEquivalents(m).some((t) => s.includes(t)));
}
