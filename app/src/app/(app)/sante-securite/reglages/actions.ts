"use server";

/**
 * Réglages d'urgence et CNESST du module Camions et santé-sécurité (étape c, 2026-12-11), par organisation
 * (lib/flotte/reglages.ts). ADMIN / SUPERADMIN seulement. Seules les clés FOURNIES changent (les autres sont gardées).
 * Aucune valeur de contact dans le code : l'administrateur les saisit ici. MCP : modules/flotte_accident.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { ecrireReglagesFlotte, lireReglagesFlotte, type ReglagesFlotte } from "@/lib/flotte/reglages";
import { normaliserReglagesUrgence } from "@/lib/flotte/accident-reglages";

/** Contacts d'urgence (2 au plus), marches à suivre (route, travail), seuil, suivi et liens CNESST. */
export const enregistrerReglagesUrgence = action(
  { nom: "sst.urgence.reglages", roles: ["ADMIN"] },
  () => async (user, entree: Partial<Pick<ReglagesFlotte, "contactsUrgence" | "marcheRoute" | "marcheTravail" | "seuilDommagesCnesst" | "suiviCnesst" | "liensCnesst">>) => {
    const { orgId } = await prismaOrg();
    const actuels = await lireReglagesFlotte(orgId);
    const r = normaliserReglagesUrgence(entree, actuels);
    if (!r.ok) return { ok: false, error: r.error };
    if (!Object.keys(r.partiel).length) return { ok: false, error: "Rien à enregistrer." };
    await ecrireReglagesFlotte(orgId, r.partiel);
    await recordAudit({
      entityType: "ORGANISATION",
      entityId: orgId,
      action: "UPDATE",
      user,
      summary: `Réglages d'urgence et CNESST modifiés (${Object.keys(r.partiel).join(", ")})`,
    });
    revalidatePath("/sante-securite/reglages");
    revalidatePath("/m/urgence");
    return { ok: true };
  },
);
