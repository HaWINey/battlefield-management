"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { OperationRefusee } from "@/lib/console/entreprises";
import { changerRoleMembre, definirCompteActif, reinitialiser2faCompte } from "@/lib/console/comptes";

/** Comptes de toutes les entreprises (console de la plateforme) — roles: "plateforme" (SUPER_ADMIN, 2FA, 8 h). */
async function essayer(fn: () => Promise<void>): Promise<ResultatAction> {
  try {
    await fn();
    revalidatePath("/admin/comptes");
    return { ok: true };
  } catch (e) {
    if (e instanceof OperationRefusee) return { ok: false, error: e.message };
    throw e;
  }
}
const texte = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");

export const compteActif = action({ nom: "plateforme.comptes.actif", roles: "plateforme" }, () => async (user, fd: FormData) =>
  essayer(() => definirCompteActif(user, texte(fd, "userId"), texte(fd, "actif") === "1")));

export const compte2fa = action({ nom: "plateforme.comptes.2fa", roles: "plateforme" }, () => async (user, fd: FormData) =>
  essayer(() => reinitialiser2faCompte(user, texte(fd, "userId"))));

export const compteRole = action({ nom: "plateforme.comptes.role", roles: "plateforme" }, () => async (user, fd: FormData) =>
  essayer(() => changerRoleMembre(user, texte(fd, "userId"), texte(fd, "organizationId"), texte(fd, "role"))));
