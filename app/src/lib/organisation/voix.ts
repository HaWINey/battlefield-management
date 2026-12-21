/**
 * Qui parle au nom de l'entreprise — module PUR (aucune dépendance serveur).
 *
 * Organisation opératrice : l'IA signe les messages aux leads avec ASSISTANT_PRENOM (défaut « Alex ») et les
 * soumissions signées d'avance portent SIGNATAIRE_SOUMISSIONS (défaut : le représentant de l'organisation).
 * Autre organisation : jamais le nom de l'opératrice — prénom de SON représentant s'il est connu,
 * sinon le nom de l'entreprise ; dans l'interface, « l'assistant IA ».
 */
import type { Identite } from "./identite";

/** Prénom de l'IA et du signataire des messages aux leads de l'opératrice (variable ASSISTANT_PRENOM, défaut « Alex »). */
export const PRENOM_OPERATRICE: string = process.env.ASSISTANT_PRENOM?.trim() || "Alex";

type AvecMarque = { marque: { operatrice: boolean } };
type IdentiteVoix = Pick<Identite, "nom" | "representant"> & AvecMarque;

export const estOperatrice = (i: AvecMarque): boolean => i.marque.operatrice === true;

/** Prénom du représentant (« Paule Essai » → « Paule ») ; absent → null. */
export function prenomRepresentant(i: Pick<Identite, "representant">): string | null {
  return i.representant?.trim().split(/\s+/)[0] || null;
}

/** Prénom de qui signe les messages aux leads : Exemple → « Jean » ; autre → prénom du représentant, sinon null. */
export function prenomSignataire(i: Pick<Identite, "representant"> & AvecMarque): string | null {
  return estOperatrice(i) ? PRENOM_OPERATRICE : prenomRepresentant(i);
}

/** « C'est Jean de Exemple Construction. » / « C'est Paule de Toitures Test. » / « Ici l'équipe de Toitures Test. » */
export function presentation(i: IdentiteVoix): string {
  const prenom = prenomSignataire(i);
  return prenom ? `C'est ${prenom} de ${i.nom}.` : `Ici l'équipe de ${i.nom}.`;
}

/**
 * Bas d'un courriel aux leads : Exemple → « — Jean » puis le nom de l'entreprise ; autre → prénom du représentant
 * puis l'entreprise, ou l'entreprise seule. `lignes` : [ligne du prénom, ligne de l'entreprise] (la 1re peut manquer).
 */
export function signatureCourriel(i: IdentiteVoix): { prenom: string | null; entreprise: string } {
  return { prenom: prenomSignataire(i), entreprise: i.nom };
}

/**
 * Signataire de l'entreprise imprimé sous la ligne de signature d'une soumission signée d'avance.
 * Opératrice → « <SIGNATAIRE_SOUMISSIONS ou représentant>, pour <signature> » ; autre → « <représentant>, pour <entreprise> »,
 * sinon null (aucune ligne de signature nominative).
 */
export function signataireSoumission(i: Pick<Identite, "nom" | "representant" | "signature"> & AvecMarque): string | null {
  const rep = i.representant?.trim();
  if (estOperatrice(i)) {
    const signataire = process.env.SIGNATAIRE_SOUMISSIONS?.trim() || rep;
    return signataire ? `${signataire}, pour ${i.signature}` : null;
  }
  return rep ? `${rep}, pour ${i.nom}` : null;
}

/** Nom de l'IA dans l'interface du CRM : Exemple → « Jean » ; autre → « l'assistant IA ». */
export const nomAssistant = (operatrice: boolean): string => (operatrice ? PRENOM_OPERATRICE : "l'assistant IA");

/** Même chose, en début de phrase : « Jean » / « L'assistant IA ». */
export const NomAssistant = (operatrice: boolean): string => (operatrice ? PRENOM_OPERATRICE : "L'assistant IA");

/** Libellé d'un message écrit par l'IA dans un fil : « Jean (IA) » / « Assistant IA ». */
export const libelleMessageIa = (operatrice: boolean): string => (operatrice ? `${PRENOM_OPERATRICE} (IA)` : "Assistant IA");

/** « Toitures Test, une entreprise de la région de Lévis » (sans ville : « Toitures Test »). Consignes d'IA hors Exemple. */
export function entrepriseEnMots(i: Pick<Identite, "nom" | "ville">): string {
  return i.ville ? `${i.nom}, une entreprise de la région de ${i.ville}` : i.nom;
}

/** Identité minimale des consignes d'IA : nom, ville et marque (opératrice ou non). */
export type IdentiteConsigne = Pick<Identite, "nom" | "ville"> & AvecMarque;

/** Origine d'un prix de matériau saisi sans fournisseur (même libellé pour toutes les organisations). */
export const libelleGrilleInterne = (_operatrice: boolean): string => "Grille de l'entreprise (à confirmer)";
