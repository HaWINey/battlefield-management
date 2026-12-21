/**
 * Plan 27 — qui voit quoi d'un événement d'agenda (pur, testé ; appliqué CÔTÉ SERVEUR : un bloc « Occupé »
 * n'emporte jamais le titre vers le navigateur ni vers le MCP).
 */
import type { Role } from "@prisma/client";

export interface EvenementPourVisibilite {
  visibilite: string;
  createurId: string | null;
  participantIds: string[];
}

const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "COMPTABLE"];
/** Rôles qui peuvent créer / modifier les événements des autres. */
export const ROLES_GESTION_AGENDA: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET"];

/** « details » = tout ; « occupe » = un bloc Occupé sans rien ; « rien » = absent du calendrier. */
export function niveauVisibilite(ev: EvenementPourVisibilite, user: { id: string; role: Role }): "details" | "occupe" | "rien" {
  const concerne = ev.createurId === user.id || ev.participantIds.includes(user.id);
  if (concerne) return "details";
  if (ev.visibilite === "PRIVE") return "occupe";
  if (ev.visibilite === "BUREAU") return BUREAU.includes(user.role) ? "details" : "rien";
  return "details";
}

/** Peut-il modifier / supprimer l'événement ? Créateur, participant, ou gestionnaire de l'agenda. */
export function peutModifier(ev: EvenementPourVisibilite, user: { id: string; role: Role }): boolean {
  return ROLES_GESTION_AGENDA.includes(user.role) || ev.createurId === user.id || ev.participantIds.includes(user.id);
}

/** Peut-il mettre d'autres personnes que lui-même (ou toute l'équipe) dans un événement ? */
export function peutAssignerAutres(role: Role): boolean {
  return ROLES_GESTION_AGENDA.includes(role);
}
