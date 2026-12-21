"use server";

/**
 * Widgets (vague 18) : planche de la personne connectée, par écran (« bureau » = /widgets, « telephone » = /m/widgets).
 * Chacun ne lit et ne modifie QUE la sienne. Rien n'est envoyé. Pont MCP : lib/mcp/pont/modules/widgets.ts.
 */
import type { Role } from "@prisma/client";
import { action, type ResultatAction } from "@/server/action";
import { droitsDe } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerPlanche as chargerPlancheLib, type WidgetCharge } from "@/lib/widgets/charger";
import { enregistrerPlanche as enregistrerPlancheLib, estEcran, reinitialiserPlanche } from "@/lib/widgets/planche";
import type { WidgetPose } from "@/lib/widgets/types";

const ROLES: Role[] = ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE"];

/** Planche + données de chaque widget (rafraîchissement de l'écran). */
export const chargerPlanche = action({ nom: "widgets.chargerPlanche", roles: ROLES }, () => async (_user, ecran: string): Promise<ResultatAction & { widgets?: WidgetPose[]; charges?: WidgetCharge[]; parDefaut?: boolean }> => {
  if (!estEcran(ecran)) return { ok: false, error: "Écran inconnu (bureau ou telephone)." };
  const p = await chargerPlancheLib(ecran);
  return { ok: true, widgets: p.widgets, charges: p.charges, parDefaut: p.parDefaut };
});

/** Remplace la planche (validation stricte : widgets connus et permis, tailles, options, 40 au plus). */
export const enregistrerPlanche = action({ nom: "widgets.enregistrerPlanche", roles: ROLES }, () => async (user, ecran: string, widgets: unknown): Promise<ResultatAction & { nombre?: number }> => {
  if (!estEcran(ecran)) return { ok: false, error: "Écran inconnu (bureau ou telephone)." };
  const { db, orgId } = await prismaOrg();
  const droits = await droitsDe(orgId).catch(() => null);
  const r = await enregistrerPlancheLib(db, { organizationId: orgId, userId: user.id, role: user.role }, ecran, widgets, droits);
  return r.ok ? { ok: true, nombre: r.widgets.length } : { ok: false, error: r.erreur };
});

/** Oublie la planche enregistrée : la planche par défaut du rôle revient. */
export const reinitialiser = action({ nom: "widgets.reinitialiser", roles: ROLES }, () => async (user, ecran: string): Promise<ResultatAction> => {
  if (!estEcran(ecran)) return { ok: false, error: "Écran inconnu (bureau ou telephone)." };
  const { db, orgId } = await prismaOrg();
  await reinitialiserPlanche(db, { organizationId: orgId, userId: user.id }, ecran);
  return { ok: true };
});
