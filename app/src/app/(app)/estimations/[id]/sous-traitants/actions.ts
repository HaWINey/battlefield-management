"use server";
/**
 * Demande de prix d'UN projet aux sous-traitants depuis l'estimation (parcours matériaux, lot 4).
 * Logique dans lib/sous-traitants/prix-projet.ts ; ici : rôles, messages d'erreur, rafraîchissement de l'écran.
 */
import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import {
  ErreurPrixProjet,
  apercuDemandePrix,
  envoyerDemandePrix,
  noterPrixProjet,
  preparerDemandesPrix,
  revoquerLien3dDemande,
  utiliserPrixProjet,
  type EntreeEnvoi,
  type Preparation,
} from "@/lib/sous-traitants/prix-projet";
import { prismaOrg } from "@/lib/organisation/db";

const ROLES = ["ADMIN", "OFFICE"] as const;

const erreur = (e: unknown): { ok: false; error: string } => {
  if (e instanceof ErreurPrixProjet) return { ok: false, error: e.message };
  throw e;
};

/** Lecture : travaux par spécialité, sous-traitants à cocher, devis proposé, demandes déjà envoyées et prix reçus. */
export const lirePrixSousTraitants = action({ nom: "estimations.lirePrixSousTraitants", roles: [...ROLES] }, () => async (_user, estimateId: string): Promise<ResultatAction & { preparation?: Preparation }> => {
  try {
    return { ok: true, preparation: await preparerDemandesPrix(estimateId) };
  } catch (e) {
    return erreur(e);
  }
});

/** Aperçu exact du courriel (rien n'est envoyé). */
export const apercuPrixSousTraitants = action({ nom: "estimations.apercuPrixSousTraitants", roles: [...ROLES] }, () => async (_user, p: EntreeEnvoi): Promise<ResultatAction & { sujet?: string; html?: string; a?: string[]; devis?: string; conception3d?: { version: number; titre: string } | null }> => {
  try {
    return { ok: true, ...(await apercuDemandePrix(p)) };
  } catch (e) {
    return erreur(e);
  }
});

/** Envoi (courriels planifiés aux heures ouvrables, relance unique à J+3 ouvrables). */
export const envoyerPrixSousTraitants = action({ nom: "estimations.envoyerPrixSousTraitants", roles: [...ROLES] }, () => async (user, p: EntreeEnvoi): Promise<ResultatAction & { ref?: string; envois?: number; conception3d?: { version: number } | null }> => {
  try {
    const r = await envoyerDemandePrix(p, { id: user.id, nom: user.name ?? user.email ?? null });
    await recordAudit({ entityType: "QUOTE", entityId: p.estimateId, action: "UPDATE", user, summary: `Demande de prix ${r.ref} (${p.specialite}) envoyée à ${r.envois} sous-traitant(s)${r.conception3d ? `, avec la 3D (version ${r.conception3d.version})` : ""}` });
    revalidatePath(`/estimations/${p.estimateId}`);
    return { ok: true, id: r.demandeId, ref: r.ref, envois: r.envois, conception3d: r.conception3d };
  } catch (e) {
    return erreur(e);
  }
});

async function estimationDeReponse(reponseId: string) {
  const r = await (await prismaOrg()).db.reponsePrixProjet.findUnique({ where: { id: reponseId }, select: { demande: { select: { estimateId: true, ref: true } }, sousTraitant: { select: { nom: true } } } });
  return r;
}

/** Saisie à la main d'un prix (reçu au téléphone, lu dans un courriel) ou « pas disponible ». */
export const noterPrixSousTraitant = action({ nom: "estimations.noterPrixSousTraitant", roles: [...ROLES] }, () => async (user, reponseId: string, p: { montant: number | null; delai?: string | null; conditions?: string | null; statut?: "REPONDUE" | "REFUSEE" }): Promise<ResultatAction> => {
  if (p.statut !== "REFUSEE" && (p.montant === null || !Number.isFinite(p.montant) || p.montant <= 0)) return { ok: false, error: "Montant invalide." };
  try {
    await noterPrixProjet(reponseId, p);
    const r = await estimationDeReponse(reponseId);
    if (r) {
      await recordAudit({ entityType: "QUOTE", entityId: r.demande.estimateId, action: "UPDATE", user, summary: `Demande de prix ${r.demande.ref} : ${p.statut === "REFUSEE" ? `${r.sousTraitant.nom} pas disponible` : `prix de ${r.sousTraitant.nom} noté (${p.montant} $)`}` });
      revalidatePath(`/estimations/${r.demande.estimateId}`);
    }
    return { ok: true };
  } catch (e) {
    return erreur(e);
  }
});

/** « Utiliser ce prix » : coût du sous-traitant posé sur les options qui ont ces travaux, puis recalcul. */
export const utiliserPrixSousTraitant = action({ nom: "estimations.utiliserPrixSousTraitant", roles: [...ROLES] }, () => async (user, reponseId: string, optionIds?: string[] | null): Promise<ResultatAction & { options?: string[]; avertissement?: string | null }> => {
  try {
    const res = await utiliserPrixProjet(reponseId, user.name ?? user.email ?? null, optionIds ?? null);
    const r = await estimationDeReponse(reponseId);
    if (r) {
      await recordAudit({ entityType: "QUOTE", entityId: r.demande.estimateId, action: "UPDATE", user, summary: `Prix de ${r.sousTraitant.nom} (${r.demande.ref}) utilisé : ${res.options.join(", ")}` });
      revalidatePath(`/estimations/${r.demande.estimateId}`);
    }
    return { ok: true, ...res };
  } catch (e) {
    return erreur(e);
  }
});

/** Coupe le lien 3D anonyme d'une demande de prix (tous ses sous-traitants) ; la page de réponse reste ouverte. */
export const revoquerLien3dSousTraitants = action({ nom: "estimations.revoquerLien3dSousTraitants", roles: [...ROLES] }, () => async (user, demandeId: string): Promise<ResultatAction> => {
  try {
    const r = await revoquerLien3dDemande(demandeId);
    await recordAudit({ entityType: "QUOTE", entityId: r.estimateId, action: "UPDATE", user, summary: `Lien 3D de la demande de prix ${r.ref} coupé` });
    revalidatePath(`/estimations/${r.estimateId}`);
    return { ok: true };
  } catch (e) {
    return erreur(e);
  }
});
