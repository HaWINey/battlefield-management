"use server";

/** « En route » : texto au client d'un chantier ou d'un rendez-vous, envoyé par la personne qui part (bouton). */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { enRouteVersLead, enRouteVersProjet } from "@/lib/projects/en-route";

/** Vers un chantier. Tout membre de l'équipe qui voit le projet (le terrain compris). Jamais un sous-traitant. */
export const enRouteProjet = action({ nom: "en-route.projet", roles: "connecte" }, () => async (user, projectId: string, minutes: number) => {
  if (user.role === "SOUS_TRAITANT") return { ok: false as const, error: "Accès refusé." };
  await exigerProjetVisible(user, projectId);
  const r = await enRouteVersProjet(projectId, Number(minutes), { id: user.id, nom: user.name ?? null });
  if (r.ok) revalidatePath(`/projets/${projectId}`);
  return r;
});

/** Vers un rendez-vous avec un lead (bureau). */
export const enRouteRdv = action({ nom: "en-route.rdv", roles: ["ADMIN", "OFFICE"] }, () => async (_user, leadId: string, minutes: number) => {
  const r = await enRouteVersLead(leadId, Number(minutes));
  if (r.ok) revalidatePath(`/leads/${leadId}`);
  return r;
});
