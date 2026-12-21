"use server";

import { cookies } from "next/headers";
import { action } from "@/server/action";
import { majSession } from "@/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { COOKIE_ORG_PREFEREE } from "@/lib/organisation/active";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { accueilDuRole } from "@/lib/securite/permissions";

/**
 * Changer d'organisation active (étape 7 T7.9, R5). Vérifie le Membership ACTIF (refus sinon), ré-émet
 * le jeton (le callback jwt de src/auth.ts revérifie et prend le rôle de ce Membership), mémorise le choix
 * (cookie relu à la prochaine connexion) ; le navigateur recharge ensuite l'app sur l'accueil du rôle.
 * Nom en « securite. » : permis aussi aux rôles à liste d'actions (CHARGE_PROJET, COMPTABLE).
 */
export const changerOrganisation = action({ nom: "securite.organisation.changer", roles: "connecte" }, () => async (user, organizationId: string) => {
  if (typeof organizationId !== "string" || !organizationId) return { ok: false, error: "Entreprise inconnue." };
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: user.id, organizationId } },
    select: { actif: true, role: true, organization: { select: { nom: true } } },
  });
  if (!m?.actif || m.role === "SOUS_TRAITANT") return { ok: false, error: "Vous n'êtes pas membre actif de cette entreprise." };
  await majSession({ orgId: organizationId } as never);
  viderCacheAppartenance(user.id);
  cookies().set(COOKIE_ORG_PREFEREE, organizationId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 24 * 3600 });
  await recordAudit({ entityType: "ORGANISATION", entityId: organizationId, action: "UPDATE", user, summary: `Changement d'entreprise active : ${m.organization.nom}` });
  return { ok: true, accueil: accueilDuRole(m.role) };
});
