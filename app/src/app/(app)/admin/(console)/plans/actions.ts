"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { AdministrationAccesRefusee, creerPlan, modifierPlan, supprimerPlan, type DonneesPlan } from "@/lib/acces/administration";
import { CLES_FONCTIONS, CLES_LIMITES } from "@/lib/acces/fonctions";

/** Plans de la plateforme (module 13 §3 « Plans », CRUD) — SUPERADMIN seulement (roles: []). */

function lire(fd: FormData): DonneesPlan {
  const limites: Record<string, number | null> = {};
  for (const c of CLES_LIMITES) {
    const v = String(fd.get(`limite:${c}`) ?? "").trim().replace(",", ".");
    if (v === "") continue; // vide = aucune limite (plafonnée au maximum absolu pour le stockage)
    limites[c] = Number(v);
  }
  return {
    code: String(fd.get("code") ?? ""),
    nom: String(fd.get("nom") ?? ""),
    description: String(fd.get("description") ?? ""),
    features: Object.fromEntries(CLES_FONCTIONS.map((c) => [c, fd.get(`fonction:${c}`) === "on"])),
    limites,
    illimite: fd.get("illimite") === "on",
    actif: fd.get("actif") === "on",
  };
}

const refus = (e: unknown) => {
  if (e instanceof AdministrationAccesRefusee) return { ok: false, error: e.message };
  throw e;
};

export const enregistrerPlan = action({ nom: "admin.plans.enregistrer", roles: "plateforme" }, () => async (_user, id: string | null, fd: FormData) => {
  try {
    if (id) await modifierPlan(id, lire(fd));
    else await creerPlan(lire(fd));
  } catch (e) {
    return refus(e);
  }
  revalidatePath("/admin/plans");
  return { ok: true };
});

export const supprimerPlanAdmin = action({ nom: "admin.plans.supprimer", roles: "plateforme" }, () => async (_user, id: string) => {
  try {
    const r = await supprimerPlan(id);
    revalidatePath("/admin/plans");
    return { ok: true, error: r === "desactive" ? "Plan attribué à des entreprises : désactivé au lieu d'être supprimé." : undefined };
  } catch (e) {
    return refus(e);
  }
});
