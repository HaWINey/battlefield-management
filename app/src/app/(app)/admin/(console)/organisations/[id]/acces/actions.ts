"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { AdministrationAccesRefusee, attribuerPlan, definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";
import { recalculerStockage } from "@/lib/acces/stockage";

/**
 * Accès aux modules et quotas d'une entreprise (module 13 §3 « Fiche entreprise », onglets « Accès aux modules » et
 * « Quotas et limites ») — SUPERADMIN seulement (roles: [] = SUPERADMIN, voir requireRole). L'organisation visée est
 * celle de l'URL, pas l'organisation active : écritures explicites par prismaPourOrg (lib/acces/administration.ts).
 */

// Pas de fonction async au premier niveau d'un fichier "use server" (elle deviendrait une action appelable) : promesse simple.
const existe = (orgId: string): Promise<boolean> =>
  prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } }).then((o) => !!o);

function rafraichir(orgId: string) {
  revalidatePath(`/admin/organisations/${orgId}/acces`);
  revalidatePath(`/admin/organisations/${orgId}/quotas`);
}

const refus = (e: unknown) => {
  if (e instanceof AdministrationAccesRefusee) return { ok: false, error: e.message };
  throw e;
};

/** valeur : true/false (fonction), nombre ou null = aucune limite (limite), "plan" = retirer la surcharge. */
export const definirAccesOrganisation = action({ nom: "admin.acces.definir", roles: "plateforme" }, () => async (user, orgId: string, cle: string, valeur: boolean | number | null | "plan", motif: string = "") => {
  if (!(await existe(orgId))) return { ok: false, error: "Organisation introuvable." };
  try {
    if (valeur === "plan") await retirerSurcharge(orgId, cle, user);
    else await definirSurcharge(orgId, cle, valeur, motif, user);
  } catch (e) {
    return refus(e);
  }
  rafraichir(orgId);
  return { ok: true };
});

export const attribuerPlanOrganisation = action({ nom: "admin.acces.plan", roles: "plateforme" }, () => async (user, orgId: string, planId: string) => {
  if (!(await existe(orgId))) return { ok: false, error: "Organisation introuvable." };
  try {
    await attribuerPlan(orgId, planId, user);
  } catch (e) {
    return refus(e);
  }
  rafraichir(orgId);
  return { ok: true };
});

export const recalculerStockageOrganisation = action({ nom: "admin.acces.recalculStockage", roles: "plateforme" }, () => async (_user, orgId: string) => {
  if (!(await existe(orgId))) return { ok: false, error: "Organisation introuvable." };
  await recalculerStockage(orgId);
  rafraichir(orgId);
  return { ok: true };
});

/**
 * Import de l'historique (lot H7) — « Recharger l'enveloppe » : + pages et / ou + $ US sur les limites cumulatives de
 * l'entreprise (surcharges journalisées avec le motif), puis reprise du plus ancien lot en pause.
 */
export const rechargerHistoriqueOrganisation = action({ nom: "admin.acces.rechargerHistorique", roles: "plateforme" }, () => async (user, orgId: string, pages: number, usd: number, motif: string = "") => {
  if (!(await existe(orgId))) return { ok: false, error: "Organisation introuvable." };
  const { rechargerEnveloppe } = await import("@/lib/historique/console");
  try {
    const r = await rechargerEnveloppe(orgId, { pages: Number(pages) || 0, usd: Number(usd) || 0, motif }, user);
    rafraichir(orgId);
    revalidatePath(`/admin/entreprises/${orgId}`);
    return { ok: true, lotRepris: r.lotRepris };
  } catch (e) {
    return refus(e);
  }
});
