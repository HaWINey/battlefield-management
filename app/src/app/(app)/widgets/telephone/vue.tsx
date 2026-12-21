import { notFound } from "next/navigation";
import type { Role } from "@prisma/client";
import { requireUser } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { droitsDe } from "@/lib/acces/droits";
import { lirePlanche } from "@/lib/widgets/planche";
import { ROLES_SANS_WIDGET, widgetParId } from "@/lib/widgets/registre";
import { listerJetonsWidget } from "@/lib/widgets/jeton";
import { TelephoneClient, type ChoixWidget, type LienExistant } from "./telephone-client";

/**
 * Widgets sur l'écran d'accueil du téléphone (vague 18) — page commune à /m/widgets/telephone et /widgets/telephone.
 * Choix parmi les widgets de la planche « téléphone » de la personne (sinon sa planche par défaut), 6 au plus par lien.
 */
export async function VueTelephone({ retour }: { retour: string }) {
  const user = await requireUser();
  if (ROLES_SANS_WIDGET.includes(user.role as Role)) notFound();
  const { db, orgId } = await prismaOrg();
  const droits = await droitsDe(orgId).catch(() => null);
  const [planche, liens] = await Promise.all([
    lirePlanche(db, { organizationId: orgId, userId: user.id, role: user.role as Role }, "telephone", droits),
    listerJetonsWidget(db, orgId, user.id),
  ]);
  const choix: ChoixWidget[] = planche.widgets.map((p) => ({
    pose: p,
    titre: p.titre || widgetParId(p.widgetId)?.titre || p.widgetId,
    description: widgetParId(p.widgetId)?.description ?? "",
  }));
  const existants: LienExistant[] = liens.map((l) => ({
    id: l.id,
    nom: l.nom,
    widgets: l.widgets.map((p) => p.titre || widgetParId(p.widgetId)?.titre || p.widgetId),
    creeLe: l.creeLe.toISOString(),
    dernierUsageLe: l.dernierUsageLe?.toISOString() ?? null,
  }));
  return <TelephoneClient choix={choix} liens={existants} retour={retour} />;
}
