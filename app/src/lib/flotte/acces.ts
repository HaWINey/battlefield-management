/**
 * Règles d'accès du module Camions et santé-sécurité (2026-12-11). Vérifiées CÔTÉ SERVEUR (actions, pages, MCP).
 * - Responsable (bureau) : SUPERADMIN, ADMIN, OFFICE.
 * - Finances (coûts, prix d'achat) : canEditFinance.
 * - Traceur (`emplacementTraceur`) : SUPERADMIN / ADMIN seulement, JAMAIS renvoyé par un outil MCP.
 * - Sous-traitants : rien (le rôle n'entre pas dans le CRM).
 */
import type { Role, Vehicle } from "@prisma/client";
import { canEditFinance } from "@/lib/session";

export const estResponsableFlotte = (role: Role): boolean => role === "SUPERADMIN" || role === "ADMIN" || role === "OFFICE";
export const voitCouts = (role: Role): boolean => canEditFinance(role);
export const voitTraceur = (role: Role): boolean => role === "SUPERADMIN" || role === "ADMIN";
/** Employé du module : tout compte du CRM sauf sous-traitant et vendeur porte-à-porte. */
export const estMembreFlotte = (role: Role): boolean => role !== "SOUS_TRAITANT" && role !== "VENDEUR_PAP";

type V = Partial<Vehicle> & Record<string, unknown>;

/** Retire d'une fiche véhicule ce que le rôle ne doit pas voir. `mcp: true` retire toujours le traceur. */
export function ficheVisible<T extends V>(v: T, role: Role, opts: { mcp?: boolean } = {}): T {
  const copie: V = { ...v };
  if (opts.mcp || !voitTraceur(role)) delete copie.emplacementTraceur;
  if (!voitCouts(role)) {
    delete copie.prixAchat;
    delete copie.dateAchat;
    delete copie.fixedAssetId;
    delete copie.fixedAsset;
    delete copie.vendorId;
    delete copie.expenses;
    delete copie.bills;
  }
  return copie as T;
}

/** Retire le coût d'une entrée d'entretien pour les rôles sans finances. */
export function entretienVisible<T extends { cout?: unknown; expenseId?: unknown; billId?: unknown }>(e: T, role: Role): T {
  if (voitCouts(role)) return e;
  const { cout: _c, expenseId: _e, billId: _b, ...reste } = e;
  return reste as T;
}
