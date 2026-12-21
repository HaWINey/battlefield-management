/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T1.1) — règles d'accès du porte-à-porte. Module PUR (aucun accès à la
 * base) : importable par les tests, le middleware et les routes.
 *
 * - Gestionnaire (SUPERADMIN, ADMIN, OFFICE : niveau « tous » de la ressource porte_a_porte) : tout.
 * - Vendeur (VENDEUR_PAP, niveau « soi ») : SES territoires, les portes de ces territoires, SES leads, SES commissions.
 * - Tout autre rôle : rien (403).
 */
import type { Role } from "@prisma/client";
import { niveau } from "@/lib/securite/permissions";

export type UtilisateurPap = { id: string; role: Role };

/** Accès de gestion (territoires en écriture, équipe, statistiques globales, commissions des autres, réglages). */
export function estGestionnairePap(user: UtilisateurPap): boolean {
  return niveau(user.role, "porte_a_porte") === "tous";
}

/** Un accès quelconque au module (gestion ou vendeur). */
export function aAccesPap(user: UtilisateurPap): boolean {
  return niveau(user.role, "porte_a_porte") !== null;
}

/** Rôles des actions de gestion (`action({ roles })`) et des actions du vendeur. */
export const ROLES_GESTION_PAP: Role[] = ["ADMIN", "OFFICE"];
export const ROLES_TERRAIN_PAP: Role[] = ["ADMIN", "OFFICE", "VENDEUR_PAP"];

function refus(message: string): Response {
  return new Response(JSON.stringify({ error: message }), { status: 403, headers: { "content-type": "application/json; charset=utf-8" } });
}

/** 403 si l'utilisateur n'est pas gestionnaire, sinon null. */
export function refusGestionPap(user: UtilisateurPap): Response | null {
  return estGestionnairePap(user) ? null : refus("Accès refusé : réservé à la gestion du porte-à-porte.");
}

/** 403 si l'utilisateur n'a aucun accès au module, sinon null. */
export function refusAccesPap(user: UtilisateurPap): Response | null {
  return aAccesPap(user) ? null : refus("Accès refusé.");
}
