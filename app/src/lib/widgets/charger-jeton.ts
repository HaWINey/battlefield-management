/**
 * Widgets (vague 18) — chargement SANS session, pour un lien de widgets du téléphone (lib/widgets/jeton.ts).
 * Construit le CtxWidget à partir du jeton (utilisateur et rôle relus dans Membership par verifierJetonWidget) et passe
 * par executerWidget (lib/widgets/charger.ts) : mêmes contrôles qu'à l'écran (widget connu, permis au rôle ACTUEL et au
 * forfait de l'organisation, options par défaut, délai, erreur → « vide »). Jamais de banque : `peutBanque` forcé à false.
 */
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { droitsDe } from "@/lib/acces/droits";
import { journal } from "@/lib/journal";
import { executerPoses } from "./charger";
import type { CtxWidget, DonneesWidget, WidgetPose } from "./types";

export interface UtilisateurJeton {
  id: string;
  role: Role;
  nom: string | null;
  resourceId: string | null;
}

export interface WidgetEcran {
  titre: string;
  donnees: DonneesWidget;
}

/** Contexte d'un widget pour l'utilisateur du jeton, dans l'organisation du jeton (aucune session lue). */
export function contexteJeton(utilisateur: UtilisateurJeton, organizationId: string, maintenant: Date): CtxWidget {
  return {
    db: prismaPourOrg(prisma, organizationId),
    organizationId,
    utilisateur: { id: utilisateur.id, role: utilisateur.role, nom: utilisateur.nom, resourceId: utilisateur.resourceId },
    maintenant,
    peutBanque: false,
  };
}

/** Charge les poses du jeton (dans l'ordre). Ne lève pas : un widget en panne rend « vide ». */
export async function chargerWidgetsPour(
  utilisateur: UtilisateurJeton,
  organizationId: string,
  poses: WidgetPose[],
  maintenant: Date = new Date(),
): Promise<WidgetEcran[]> {
  const droits = await droitsDe(organizationId).catch((e) => {
    journal.warn("[widgets.ecran] droits illisibles : widgets à fonction refusés", e);
    return null;
  });
  const ctx = contexteJeton(utilisateur, organizationId, maintenant);
  const charges = await avecOrganisation(organizationId, () => executerPoses(poses, ctx, droits));
  return charges.map((c) => ({ titre: c.titre, donnees: c.donnees }));
}

/** UNE pose (variante de chargerWidget sans session). */
export async function chargerWidgetPour(utilisateur: UtilisateurJeton, organizationId: string, pose: WidgetPose, maintenant: Date = new Date()): Promise<WidgetEcran> {
  const [w] = await chargerWidgetsPour(utilisateur, organizationId, [pose], maintenant);
  return w;
}
