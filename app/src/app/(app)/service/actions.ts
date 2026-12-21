"use server";
/**
 * Après-vente : demandes de service. Chaque action a son entrée dans le connecteur (lib/mcp/pont/modules/service.ts).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { creerDemande, modifierDemande, type ModifDemande, type NouvelleDemande } from "@/lib/service/service";

const ROLES = ["ADMIN", "OFFICE"] as const;

/** Nouvelle demande de service (garantie détectée et figée à la création). Rien n'est envoyé au client. */
export const serviceCreer = action({ nom: "service.creer", roles: [...ROLES] }, () => async (user, d: NouvelleDemande) => {
  // champs de la page de suivi (endroit touché, photos) : jamais par cette action
  const { element: _e, photoIds: _p, lignePreferee: _l, ...saisie } = d ?? ({} as NouvelleDemande);
  const r = await creerDemande({ id: user.id, name: user.name }, saisie);
  if (r.ok) {
    revalidatePath("/service");
    revalidatePath(`/clients/${saisie.clientId}`);
    if (saisie.projectId) revalidatePath(`/projets/${saisie.projectId}`);
  }
  return r;
});

/** Statut, date de visite (crée ou déplace la tâche), couverture par la garantie, résolution. */
export const serviceModifier = action({ nom: "service.modifier", roles: [...ROLES] }, () => async (user, id: string, m: ModifDemande) => {
  const r = await modifierDemande({ id: user.id, name: user.name }, id, m ?? {});
  if (r.ok) {
    revalidatePath("/service");
    revalidatePath(`/service/${id}`);
    // Fiches du client et du projet aussi (L2B-12) : la demande y est affichée.
    const d = await (await prismaOrg()).db.demandeService.findFirst({ where: { id }, select: { clientId: true, projectId: true } });
    if (d) revalidatePath(`/clients/${d.clientId}`);
    if (d?.projectId) revalidatePath(`/projets/${d.projectId}`);
  }
  return r;
});
