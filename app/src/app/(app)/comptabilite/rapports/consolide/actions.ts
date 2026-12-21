"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { rolesPour } from "@/lib/securite/permissions";
import { action } from "@/server/action";
import { organisationsConsolidables } from "@/lib/accounting/consolidation";

/**
 * Étape 7 T7.12 — marque (ou démarque) un compte comme intercompagnie dans UNE organisation où l'utilisateur
 * a le droit d'écriture comptable (vérifié par son Membership dans CETTE organisation, pas seulement l'active).
 */
export const marquerIntercompagnie = action(
  { nom: "comptabilite.intercompagnie", roles: rolesPour("comptabilite.ecriture") },
  () => async (user, organizationId: string, accountId: string, valeur: boolean) => {
    const orgs = await organisationsConsolidables(user.id);
    const org = orgs.find((o) => o.id === organizationId);
    if (!org?.ecriture) return { ok: false, error: "Accès refusé à cette organisation." };
    const db = prismaPourOrg(prisma, organizationId);
    const compte = await db.account.findFirst({ where: { id: accountId, organizationId }, select: { id: true, numero: true, nom: true, intercompagnie: true } });
    if (!compte) return { ok: false, error: "Compte introuvable." };
    if (compte.intercompagnie === !!valeur) return { ok: true };
    await db.$transaction(async (t) => {
      await t.account.update({ where: { id: compte.id }, data: { intercompagnie: !!valeur } });
      await t.auditLog.create({
        data: {
          organizationId,
          entityType: "ORGANISATION",
          entityId: organizationId,
          action: "UPDATE",
          userId: user.id,
          userName: user.name ?? "",
          summary: `Compte ${compte.numero} · ${compte.nom} ${valeur ? "marqué" : "retiré des"} intercompagnie${valeur ? "" : "s"} (consolidation)`,
          changes: { accountId: compte.id, intercompagnie: { avant: compte.intercompagnie, apres: !!valeur } },
        },
      });
    });
    revalidatePath("/comptabilite/rapports/consolide");
    return { ok: true };
  },
);
