"use server";

import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { accepterValeurs, analyserHistorique, PropositionRefusee, refuserValeurs } from "@/lib/historique/estimateur-donnees";
import { SuiviRefuse, garderValeurs, retirerValeurs } from "@/lib/historique/suivi";

/**
 * « Votre estimateur d'après votre historique » (lot H4). Domaine « historique » → fonction import_historique (retirée :
 * lecture seule, plus d'analyse ni d'acceptation). Accepter écrit au catalogue de l'estimateur : ADMIN seulement.
 */
const qui = (u: { id: string; name?: string | null; email?: string | null }) => ({ id: u.id, name: u.name ?? null, email: u.email ?? null });
const CHEMIN = "/estimations/historique/estimateur";

function refus(e: unknown): ResultatAction {
  if (e instanceof PropositionRefusee || e instanceof SuiviRefuse) return { ok: false, error: e.message };
  throw e;
}

/** Analyse tout l'historique validé : postes, repères et nouvelle version de la proposition d'estimateur. */
export const analyserHistoriqueAction = action({ nom: "historique.analyser", roles: ["ADMIN", "OFFICE"] }, () => async (user): Promise<ResultatAction & { version?: number }> => {
  const orgId = await getOrgId();
  try {
    const r = await analyserHistorique(orgId, user.id);
    await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user: qui(user), summary: `Import de l'historique : estimateur analysé (version ${r.version}, ${r.mode === "CONSTRUIRE" ? "construire" : "adapter"}, ${r.postes} poste(s), ${r.valeurs} valeur(s) proposée(s))` });
    revalidatePath(CHEMIN);
    return { ok: true, version: r.version };
  } catch (e) {
    return refus(e);
  }
});

/** Accepte des valeurs proposées (ids) ou tout ce qui est acceptable en bloc (« tout »). */
export const accepterValeursAction = action({ nom: "historique.accepter", roles: ["ADMIN"] }, () => async (user, propositionId: string, choix: string[] | "tout"): Promise<ResultatAction & { n?: number }> => {
  if (choix !== "tout" && (!Array.isArray(choix) || choix.length > 2000 || choix.some((x) => typeof x !== "string"))) return { ok: false, error: "Choix invalide." };
  const orgId = await getOrgId();
  try {
    const b = await accepterValeurs(orgId, user.id, propositionId, choix);
    await recordAudit({
      entityType: "ORGANISATION", entityId: propositionId, action: "UPDATE", user: qui(user),
      summary: `Import de l'historique : ${b.acceptees} valeur(s) acceptée(s) au catalogue (${b.politiques} politique(s), ${b.materiaux} matériau(x), ${b.taches} tâche(s), ${b.assemblages} poste(s) type, ${b.gabarits} texte(s) de soumission)`,
    });
    revalidatePath(CHEMIN);
    revalidatePath("/estimations/bibliotheque");
    return { ok: true, n: b.acceptees };
  } catch (e) {
    return refus(e);
  }
});

export const refuserValeursAction = action({ nom: "historique.refuser", roles: ["ADMIN"] }, () => async (user, propositionId: string, ids: string[]): Promise<ResultatAction & { n?: number }> => {
  if (!Array.isArray(ids) || ids.some((x) => typeof x !== "string")) return { ok: false, error: "Choix invalide." };
  const orgId = await getOrgId();
  try {
    const n = await refuserValeurs(orgId, user.id, propositionId, ids);
    revalidatePath(CHEMIN);
    return { ok: true, n };
  } catch (e) {
    return refus(e);
  }
});

const CHEMIN_REVOIR = "/estimations/historique/a-revoir";
const idsValides = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length > 0 && ids.length <= 1000 && ids.every((x) => typeof x === "string");

/** Lot H5 — « Garder » des valeurs à revoir : elles restent au catalogue telles quelles. */
export const garderValeursAction = action({ nom: "historique.garder", roles: ["ADMIN"] }, () => async (user, ids: string[]): Promise<ResultatAction & { n?: number }> => {
  if (!idsValides(ids)) return { ok: false, error: "Choix invalide." };
  const orgId = await getOrgId();
  const n = await garderValeurs(orgId, user.id, ids);
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user: qui(user), summary: `Import de l'historique : ${n} valeur(s) à revoir gardée(s) au catalogue` });
  revalidatePath(CHEMIN_REVOIR);
  revalidatePath(CHEMIN);
  return { ok: true, n };
});

/** Lot H5 — « Retirer du catalogue » des valeurs à revoir (ce qu'elles ont écrit est retiré, la provenance aussi). */
export const retirerValeursAction = action({ nom: "historique.retirer", roles: ["ADMIN"] }, () => async (user, ids: string[]): Promise<ResultatAction & { n?: number }> => {
  if (!idsValides(ids)) return { ok: false, error: "Choix invalide." };
  const orgId = await getOrgId();
  try {
    const n = await retirerValeurs(orgId, user.id, ids);
    await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "DELETE", user: qui(user), summary: `Import de l'historique : ${n} valeur(s) retirée(s) du catalogue (provenance effacée)` });
    revalidatePath(CHEMIN_REVOIR);
    revalidatePath(CHEMIN);
    revalidatePath("/estimations/bibliotheque");
    return { ok: true, n };
  } catch (e) {
    return refus(e);
  }
});
