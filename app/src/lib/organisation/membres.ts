import type { Prisma, PrismaClient, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "./contexte";
import { estComptePartage, estInvitationEnAttente } from "./compte-partage";

/**
 * Appartenances (étape 7 T7.1). Tant que le sélecteur d'organisation (T7.9) n'existe pas, User.role
 * reste la source lue par l'app ; Membership le suit pour l'organisation active : chaque création
 * d'utilisateur crée son Membership, chaque changement de rôle le met à jour.
 */

/** Pour un user.create : `data: { …, memberships: await membershipInitial(role) }`. */
export async function membershipInitial(role: Role): Promise<{ create: { organizationId: string; role: Role }[] }> {
  const organizationId = await getOrgId();
  // Module 13 §5 : limite `utilisateurs` de l'organisation (Exemple : aucune) — QuotaDepasse, rien n'est créé.
  const { verifierPlaceUtilisateur } = await import("@/lib/acces/quotas");
  await verifierPlaceUtilisateur(organizationId);
  return { create: [{ organizationId, role }] };
}

/** Rôle de l'utilisateur dans l'organisation active (crée l'appartenance si elle manque). */
export async function synchroniserMembership(userId: string, role: Role, db: Pick<PrismaClient, "membership"> = prisma): Promise<void> {
  const organizationId = await getOrgId();
  await db.membership.upsert({
    where: { userId_organizationId: { userId, organizationId } },
    create: { userId, organizationId, role },
    update: { role },
  });
}

/** Filtre Prisma « membre actif de l'organisation » (listes d'utilisateurs d'une organisation). */
export const membreDe = (organizationId: string) =>
  ({ memberships: { some: { organizationId, actif: true } } }) satisfies Prisma.UserWhereInput;

/**
 * Utilisateur MEMBRE ACTIF de l'organisation active, sinon null (T7.11). User est une table de la plateforme :
 * toute action sur un compte désigné par son id (modifier, mot de passe, activer) passe par ici, sinon l'ADMIN
 * d'une organisation pourrait agir sur le compte d'une autre.
 */
export async function utilisateurDeLOrganisation(userId: string) {
  return prisma.user.findFirst({ where: { id: userId, ...membreDe(await getOrgId()) } });
}

/** Organisations où l'utilisateur est membre actif (sélecteur d'organisation, T7.9). */
export async function organisationsDe(userId: string): Promise<{ id: string; nom: string }[]> {
  const ms = await prisma.membership.findMany({
    where: { userId, actif: true },
    select: { organization: { select: { id: true, nom: true } } },
    orderBy: { createdAt: "asc" },
  });
  return ms.map((m) => m.organization);
}

/**
 * Le compte GLOBAL est-il partagé avec une autre entreprise que `organizationId` (rôle de plateforme, ou appartenance
 * active ou ancienne ailleurs — une invitation jamais acceptée ne compte pas) ? Règle pure : compte-partage.ts.
 * Les jetons d'invitation sont lus organisation par organisation (table scopée, RLS respecté).
 */
export async function comptePartage(userId: string, organizationId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { platformRole: true, memberships: { select: { organizationId: true, actif: true } } },
  });
  if (!u) return false;
  const appartenances = await Promise.all(
    u.memberships.map(async (m) => {
      const ailleursInactive = m.organizationId !== organizationId && !m.actif;
      const jetons = ailleursInactive
        ? await prismaPourOrg(prisma, m.organizationId).jetonActivation.findMany({ where: { userId }, select: { utiliseLe: true } })
        : [];
      return { organizationId: m.organizationId, actif: m.actif, invitationEnAttente: ailleursInactive && estInvitationEnAttente(m, jetons) };
    }),
  );
  return estComptePartage({ platformRole: u.platformRole, appartenances }, organizationId);
}

/**
 * Retire l'accès du compte à CETTE entreprise seulement (appartenance inactive), sans toucher au compte global ; les
 * invitations encore ouvertes de ce compte dans l'entreprise sont annulées (sinon le lien réactiverait l'accès).
 */
export async function retirerAppartenance(userId: string, organizationId: string, maintenant = new Date()): Promise<void> {
  await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId } }, data: { actif: false } });
  await prismaPourOrg(prisma, organizationId).jetonActivation.updateMany({
    where: { organizationId, userId, utiliseLe: null, expireLe: { gt: maintenant } },
    data: { expireLe: maintenant },
  });
}
