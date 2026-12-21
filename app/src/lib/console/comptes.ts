import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { journaliserPlateforme } from "./journal";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { OperationRefusee, placeUtilisateurOuRefus } from "./entreprises";

/**
 * Comptes de TOUTES les entreprises (console de la plateforme, décision de l'admin du 2026-11-16 : le compte Battlefield gère
 * les vrais utilisateurs). Lecture des comptes et de leurs appartenances (tables de plateforme) ; chaque modification est
 * inscrite au journal de la plateforme ET au journal de chaque entreprise concernée. Jamais sur soi-même ni sur un compte
 * de la plateforme ; aucun rôle SUPERADMIN ni SOUS_TRAITANT attribuable ici.
 */
type Admin = { id: string; name?: string | null; email?: string | null };

export const ROLES_ATTRIBUABLES: readonly Role[] = ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"];

export async function listerComptes(recherche = "", limite = 200) {
  const q = recherche.trim();
  const comptes = await prisma.user.findMany({
    where: {
      role: { not: "SOUS_TRAITANT" },
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
    },
    select: {
      id: true, name: true, email: true, role: true, active: true, platformRole: true, createdAt: true,
      memberships: { select: { organizationId: true, role: true, actif: true, organization: { select: { nom: true, statut: true } } }, orderBy: { createdAt: "asc" } },
      deuxFacteurs: { select: { actifDepuis: true } },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(limite, 500),
  });
  const derniers = await prisma.loginEvent.groupBy({ by: ["userId"], where: { succes: true, userId: { in: comptes.map((c) => c.id) } }, _max: { createdAt: true } });
  const derniere = new Map(derniers.map((d) => [d.userId, d._max.createdAt]));
  return comptes.map((c) => ({ ...c, deuxFacteursActive: !!c.deuxFacteurs?.actifDepuis, derniereConnexion: derniere.get(c.id) ?? null }));
}

async function cible(admin: Admin, userId: string) {
  if (userId === admin.id) throw new OperationRefusee("Pas sur votre propre compte.");
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, active: true, platformRole: true, role: true, memberships: { select: { organizationId: true } } } });
  if (!u) throw new OperationRefusee("Compte introuvable.");
  if (u.platformRole) throw new OperationRefusee("Compte de la plateforme : non modifiable ici.");
  if (u.role === "SOUS_TRAITANT") throw new OperationRefusee("Compte du portail des sous-traitants : se gère dans l'entreprise.");
  return u;
}

async function journaux(admin: Admin, u: { id: string; memberships: { organizationId: string }[] }, details: string) {
  await journaliserPlateforme({ admin, orgCibleId: null, ressource: "compte", ressourceId: u.id, action: "MODIFICATION", details });
  for (const m of u.memberships) {
    await prismaPourOrg(prisma, m.organizationId).auditLog.create({
      data: { organizationId: m.organizationId, entityType: "USER", entityId: u.id, action: "UPDATE", userId: admin.id, userName: `${admin.name ?? admin.email ?? "—"} (plateforme Battlefield)`, summary: details.slice(0, 500) },
    });
  }
}

/** Active ou désactive le COMPTE (toutes ses entreprises : connexion refusée). */
export async function definirCompteActif(admin: Admin, userId: string, actif: boolean) {
  const u = await cible(admin, userId);
  if (u.active === actif) return;
  if (actif) {
    const ms = await prisma.membership.findMany({ where: { userId, actif: true }, select: { organizationId: true } });
    for (const m of ms) await placeUtilisateurOuRefus(m.organizationId);
  }
  await prisma.user.update({ where: { id: userId }, data: { active: actif } });
  viderCacheAppartenance(userId);
  await journaux(admin, u, `Compte de ${u.name} ${actif ? "réactivé" : "désactivé"} par la plateforme`);
}

/** Réinitialise la 2FA du compte (à refaire à la prochaine connexion). */
export async function reinitialiser2faCompte(admin: Admin, userId: string) {
  const u = await cible(admin, userId);
  await prisma.userTwoFactor.deleteMany({ where: { userId } });
  await journaux(admin, u, `2FA de ${u.name} réinitialisée par la plateforme`);
}

/** Change le rôle du compte DANS une entreprise (jamais SUPERADMIN ni SOUS_TRAITANT). */
export async function changerRoleMembre(admin: Admin, userId: string, organizationId: string, role: string) {
  const u = await cible(admin, userId);
  if (!(ROLES_ATTRIBUABLES as readonly string[]).includes(role)) throw new OperationRefusee("Rôle non attribuable depuis la console.");
  // Exemple : ses rôles se gèrent dans son CRM (Membership.role y suit User.role).
  if (organizationId === ORG_OPERATEUR_ID) throw new OperationRefusee("Organisation opératrice : gérer ses rôles dans son CRM (Équipe).");
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } }, select: { role: true } });
  if (!m) throw new OperationRefusee("Ce compte n'est pas membre de cette entreprise.");
  if (m.role === "SUPERADMIN") throw new OperationRefusee("Rôle SUPERADMIN : non modifiable depuis la console.");
  if (m.role === role) return;
  await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId } }, data: { role: role as Role } });
  viderCacheAppartenance(userId);
  await journaux(admin, { id: u.id, memberships: [{ organizationId }] }, `Rôle de ${u.name} : ${m.role} → ${role} (plateforme)`);
}
