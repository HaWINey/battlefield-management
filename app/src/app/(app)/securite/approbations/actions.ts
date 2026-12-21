"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { deciderAction } from "@/lib/ai/actions-en-attente";
import { peutApprouverActionsIa } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { MESSAGE_FINANCES_PRIVEES, outilBanquePrive, peutVoirBanqueDe } from "@/lib/finances-privees/verrou";
import type { SessionUser } from "@/lib/session";

/** Plan 20 : une demande qui touche la banque de Exemple ne se décide que par Alex Admin. */
async function refusFinances(user: SessionUser, id: string): Promise<string | null> {
  const a = await (await prismaOrg()).db.actionEnAttente.findUnique({ where: { id }, select: { outil: true } });
  if (a && (await outilBanquePrive(a.outil)) && !peutVoirBanqueDe(user)) return MESSAGE_FINANCES_PRIVEES;
  return null;
}

/**
 * Décisions sur les actions IA en attente : SUPERADMIN, ou ADMIN d'une organisation non opératrice
 * (peutApprouverActionsIa ; session vérifiée côté serveur par action() → requireRole, puis la règle). C'est le SEUL chemin qui exécute un outil de NEEDS_APPROVAL ; le serveur MCP
 * n'importe pas ce fichier et n'a aucun outil d'approbation.
 */
export const approuverAction = action({ nom: "securite.approuver", roles: ["SUPERADMIN", "ADMIN"] }, () => async (user, id: string) => {
  if (!peutApprouverActionsIa(user)) return { ok: false, error: "Accès refusé." };
  const refus = await refusFinances(user, String(id));
  if (refus) return { ok: false, error: refus };
  const r = await deciderAction(String(id), "APPROUVER", { id: user.id, nom: user.name ?? user.email ?? "SUPERADMIN" });
  revalidatePath("/reglages/approbations"); // onglet des Réglages (l'ancienne adresse y est redirigée)
  if (!r.ok) return { ok: false, error: r.error };
  if (r.statut === "APPROUVEE") return { ok: true };
  return { ok: false, error: r.statut === "EXPIREE" ? (r.erreur ?? "Demande expirée.") : `L'outil a échoué : ${r.erreur ?? "erreur inconnue"}` };
});

export const refuserAction = action({ nom: "securite.refuser", roles: ["SUPERADMIN", "ADMIN"] }, () => async (user, id: string) => {
  if (!peutApprouverActionsIa(user)) return { ok: false, error: "Accès refusé." };
  const refus = await refusFinances(user, String(id));
  if (refus) return { ok: false, error: refus };
  const r = await deciderAction(String(id), "REFUSER", { id: user.id, nom: user.name ?? user.email ?? "SUPERADMIN" });
  revalidatePath("/reglages/approbations"); // onglet des Réglages (l'ancienne adresse y est redirigée)
  return r.ok ? { ok: true } : { ok: false, error: r.error };
});
