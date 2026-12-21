/**
 * Textos entrants des gens de la MAISON (L2A-34, lot 2a) : fonctions pures, sans base (testées seules).
 * La lecture en base (réglage, fiches) est dans lib/sms-entrant.ts.
 *
 *  - numéros internes (L'admin, bureau…) : réglage d'organisation `sms:numeros_internes` (tableau JSON de numéros),
 *    défaut = aucun (à régler par organisation) ;
 *  - expéditeur interne : employé (Resource), sous-traitant, fournisseur → jamais un lead, jamais de réponse de Alex.
 */

/** Clé du réglage d'organisation des numéros internes (tableau JSON de numéros E.164). */
export const CLE_NUMEROS_INTERNES = "sms:numeros_internes";

/** Numéros internes par défaut (à ne jamais traiter comme des clients) : aucun — à régler dans `sms:numeros_internes`. */
export const NUMEROS_INTERNES_DEFAUT: readonly string[] = [];

/** 10 derniers chiffres d'un numéro (comparaison robuste : +1, espaces, tirets). */
export const dixChiffres = (phone: string): string => (phone || "").replace(/\D/g, "").slice(-10);

/** Numéro normalisé « +1XXXXXXXXXX », ou null s'il n'a pas 10 chiffres utiles. */
export function normaliserNumero(brut: string): string | null {
  const d = (brut || "").replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}

/**
 * Valeur du réglage → liste de numéros. Absent ou illisible → défaut (jamais « aucun numéro » par accident).
 * Accepte un tableau JSON ou une liste séparée par des virgules / espaces / retours de ligne. `[]` = aucun numéro interne.
 */
export function lireNumerosInternes(brut: string | null | undefined): string[] {
  if (brut === null || brut === undefined || !brut.trim()) return [...NUMEROS_INTERNES_DEFAUT];
  let valeurs: unknown;
  try {
    valeurs = JSON.parse(brut);
  } catch {
    valeurs = brut.split(/[,;\n]+/);
  }
  if (!Array.isArray(valeurs)) return [...NUMEROS_INTERNES_DEFAUT];
  const nums = valeurs.map((v) => (typeof v === "string" ? normaliserNumero(v) : null)).filter((v): v is string => !!v);
  // Des valeurs données mais aucune lisible : défaut plutôt que d'ouvrir la porte à des leads de l'admin.
  if (!nums.length && valeurs.length) return [...NUMEROS_INTERNES_DEFAUT];
  return [...new Set(nums)];
}

export type TypeExpediteurInterne = "EMPLOYE" | "SOUS_TRAITANT" | "FOURNISSEUR";

export interface ExpediteurInterne {
  type: TypeExpediteurInterne;
  id: string;
  nom: string;
}

export const LIBELLE_EXPEDITEUR: Record<TypeExpediteurInterne, string> = {
  EMPLOYE: "employé",
  SOUS_TRAITANT: "sous-traitant",
  FOURNISSEUR: "fournisseur",
};

/** Ordre de recherche quand un numéro est sur plusieurs fiches : employé d'abord. */
const RANG_INTERNE: Record<TypeExpediteurInterne, number> = { EMPLOYE: 0, SOUS_TRAITANT: 1, FOURNISSEUR: 2 };
export function choisirExpediteurInterne(trouves: ExpediteurInterne[]): ExpediteurInterne | null {
  return [...trouves].sort((a, b) => RANG_INTERNE[a.type] - RANG_INTERNE[b.type])[0] ?? null;
}

/** Étapes de lead qui ne « retiennent » plus un numéro (lead fermé sans affaire). */
export const ETAPES_LEAD_FERMEES = ["PERDU"] as const;

export type Aiguillage = "INTERNE" | "PARTENAIRE" | "LEAD" | "NOUVEAU_LEAD";

/**
 * Où va un texto entrant :
 *  1. employé (Resource) → INTERNE, même si un lead existe pour ce numéro (les faux leads « SMS entrant » d'employés
 *     créés avant ce correctif ne doivent plus faire répondre Alex) ;
 *  2. un lead encore ouvert (toute étape sauf PERDU, clients compris) → LEAD : un ancien partenaire, sous-traitant ou
 *     fournisseur devenu client est traité comme client ;
 *  3. sous-traitant / fournisseur → INTERNE ; 4. partenaire contacté → PARTENAIRE ;
 *  5. lead fermé → LEAD (comportement d'avant) ; 6. sinon → NOUVEAU_LEAD.
 */
export function aiguillerTexte(e: {
  interne: ExpediteurInterne | null;
  partenaire: boolean;
  lead: { stage: string } | null;
}): Aiguillage {
  if (e.interne?.type === "EMPLOYE") return "INTERNE";
  const leadOuvert = !!e.lead && !(ETAPES_LEAD_FERMEES as readonly string[]).includes(e.lead.stage);
  if (leadOuvert) return "LEAD";
  if (e.interne) return "INTERNE";
  if (e.partenaire) return "PARTENAIRE";
  if (e.lead) return "LEAD";
  return "NOUVEAU_LEAD";
}

/** Marqueur posé dans la description de la tâche : un renvoi de Twilio (même MessageSid) ne la recrée pas. */
export const marqueurMessage = (providerId: string): string => `[texto ${providerId}]`;
