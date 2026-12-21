"use server";

/**
 * Santé des projets (lot 5.1) : réglages par organisation. Aujourd'hui un seul : le résumé hebdomadaire du lundi matin
 * par texto à l'admin (actif par défaut). Sans argument : lecture ; avec `resumeHebdo` : modification.
 */
import { action } from "@/server/action";
import { ecrireReglagesSante, lireReglagesSante } from "@/lib/projects/sante-taches";

export const reglagesSanteProjets = action({ nom: "sante-projets.reglages", roles: ["ADMIN", "OFFICE"] }, () => async (_user, changements: { resumeHebdo?: boolean } = {}) => {
  const reglages = typeof changements?.resumeHebdo === "boolean" ? await ecrireReglagesSante({ resumeHebdo: changements.resumeHebdo }) : await lireReglagesSante();
  return { ok: true, ...reglages };
});
