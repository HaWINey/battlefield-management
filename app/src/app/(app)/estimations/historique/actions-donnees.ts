"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import type { SessionUser } from "@/lib/session";
import { DepotRefuse, supprimerLot } from "@/lib/historique/depot";
import { RevisionRefusee, supprimerDocument, supprimerToutHistorique } from "@/lib/historique/revision-donnees";

/**
 * Suppression des données de l'historique (Loi 25 : l'entreprise efface ses données quand elle veut). Domaine
 * « historique-donnees » VOLONTAIREMENT hors de la fonction import_historique (lib/acces/fonctions.ts) : la suppression
 * reste permise en lecture seule, après la fin de l'abonnement (décision 4). Rôles et organisation vérifiés comme ailleurs.
 */
const qui = (u: SessionUser) => ({ id: u.id, name: u.name, email: u.email });

function refus(e: unknown): ResultatAction {
  if (e instanceof RevisionRefusee || e instanceof DepotRefuse) return { ok: false, error: e.message };
  throw e;
}

/** Supprime un document : original stocké, extraction, lignes et observations. */
export const supprimerDocumentAction = action({ nom: "historique-donnees.supprimerDocument", roles: ["ADMIN", "OFFICE"] }, () => async (user, documentId: string): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  const doc = await prismaPourOrg(prisma, orgId).documentHistorique.findUnique({ where: { id: documentId, organizationId: orgId }, select: { nom: true, importId: true } });
  try {
    await supprimerDocument(orgId, documentId);
  } catch (e) {
    return refus(e);
  }
  await recordAudit({ entityType: "ORGANISATION", entityId: doc?.importId ?? documentId, action: "DELETE", user: qui(user), summary: `Import de l'historique : document « ${doc?.nom ?? documentId} » supprimé (original et extraction)` });
  revalidatePath("/estimations/historique");
  return { ok: true };
});

/** Supprime un lot, ses originaux et ses lignes extraites. */
export const supprimerLotAction = action({ nom: "historique-donnees.supprimerLot", roles: ["ADMIN"] }, () => async (user, importId: string): Promise<ResultatAction> => {
  const orgId = await getOrgId();
  try {
    await supprimerLot(orgId, importId);
  } catch (e) {
    return refus(e);
  }
  await recordAudit({ entityType: "ORGANISATION", entityId: importId, action: "DELETE", user: qui(user), summary: "Import de l'historique : lot supprimé (originaux et lignes extraites)" });
  revalidatePath("/estimations/historique");
  return { ok: true };
});

/** Supprime TOUT l'historique de l'entreprise (confirmation : taper SUPPRIMER). */
export const supprimerToutAction = action({ nom: "historique-donnees.supprimerTout", roles: ["ADMIN"] }, () => async (user, confirmation: string, effacerValeurs: boolean = false): Promise<ResultatAction> => {
  if (confirmation.trim().toUpperCase() !== "SUPPRIMER") return { ok: false, error: "Tapez SUPPRIMER pour confirmer." };
  const orgId = await getOrgId();
  let r;
  try {
    r = await supprimerToutHistorique(orgId, { effacerValeurs: effacerValeurs === true });
  } catch (e) {
    return refus(e);
  }
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "DELETE", user: qui(user), summary: `Import de l'historique : TOUT supprimé (${r.lots} lot(s), ${r.documents} document(s), fichiers stockés compris${effacerValeurs === true ? `, ${r.valeursEffacees} valeur(s) acceptée(s) effacée(s) du catalogue avec leur provenance` : ""})` });
  revalidatePath("/estimations/historique");
  if (effacerValeurs === true) revalidatePath("/estimations/bibliotheque");
  return { ok: true };
});
