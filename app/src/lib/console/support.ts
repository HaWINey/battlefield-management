import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ignorerErreur } from "@/lib/journal";
import { journaliserPlateforme, journaliserPlateformeAuMieux } from "./journal";
import { dureeSupport, motifValide, sessionValide } from "./acces";
import type { CibleSupport } from "./support-jeton";

/**
 * « Se connecter en tant que » (module 13 R16). Le SUPER_ADMIN de la plateforme choisit un utilisateur d'une entreprise
 * (jamais l'opératrice, jamais un compte de la plateforme, jamais lui-même), motif obligatoire, 60 min au plus, lecture
 * seule par défaut. Début et fin : PlatformAccessLog (immuable) + journal de l'ENTREPRISE (AuditLog SESSION_SUPPORT,
 * visible par elle dans /admin/journal). Le jeton ne garde que l'id de la session (support-jeton.ts).
 */

export class SupportRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupportRefuse";
  }
}

export interface DemandeSupport {
  admin: { id: string; name?: string | null; email?: string | null };
  cibleUserId: string;
  organizationId: string;
  motif: unknown;
  dureeMin: unknown;
  lectureSeule: boolean;
}

async function journalEntreprise(organizationId: string, adminId: string, adminNom: string, sessionId: string, resume: string): Promise<void> {
  await prismaPourOrg(prisma, organizationId).auditLog.create({
    data: { organizationId, entityType: "SESSION_SUPPORT", entityId: sessionId, action: "UPDATE", userId: adminId, userName: adminNom, summary: resume },
  });
}

/** Ouvre la session (ligne PlatformSession) ; l'appelant bascule ensuite le jeton (majSession({ support: id })). */
export async function demarrerSupport(d: DemandeSupport, maintenant = new Date()): Promise<{ sessionId: string; expireLe: Date }> {
  const motif = motifValide(d.motif);
  if (!motif) throw new SupportRefuse("Motif obligatoire (quelques mots).");
  const duree = dureeSupport(d.dureeMin);
  if (d.cibleUserId === d.admin.id) throw new SupportRefuse("Impossible d'ouvrir une session support sur votre propre compte.");
  const org = await prisma.organization.findUnique({ where: { id: d.organizationId }, select: { id: true, nom: true, estOperateur: true, statut: true } });
  if (!org) throw new SupportRefuse("Entreprise introuvable.");
  if (org.estOperateur) throw new SupportRefuse("Pas de session support dans l'organisation opératrice.");
  // Module 13 R15/R17 : entreprise suspendue ou fermée → ses sessions sont coupées ; consulter = mode Conformité.
  if (org.statut === "SUSPENDUE" || org.statut === "FERMEE") throw new SupportRefuse("Entreprise suspendue ou fermée : utilisez le mode Conformité (lecture seule).");
  const cible = await prisma.user.findUnique({ where: { id: d.cibleUserId }, select: { id: true, name: true, active: true, role: true, platformRole: true } });
  if (!cible?.active || cible.role === "SOUS_TRAITANT") throw new SupportRefuse("Utilisateur introuvable ou inactif.");
  if (cible.platformRole) throw new SupportRefuse("Impossible d'incarner un compte de la plateforme.");
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: cible.id, organizationId: org.id } }, select: { actif: true, role: true } });
  if (!m?.actif || m.role === "SOUS_TRAITANT") throw new SupportRefuse("Cet utilisateur n'est pas membre actif de cette entreprise.");

  const expireLe = new Date(maintenant.getTime() + duree * 60_000);
  const s = await prisma.platformSession.create({
    data: { type: "SUPPORT", adminUserId: d.admin.id, orgCibleId: org.id, cibleUserId: cible.id, motif, lectureSeule: d.lectureSeule, expireLe },
    select: { id: true },
  });
  const nom = d.admin.name ?? d.admin.email ?? "—";
  const mode = d.lectureSeule ? "lecture seule" : "lecture et écriture";
  await journaliserPlateforme({ admin: d.admin, orgCibleId: org.id, ressource: "session-support", ressourceId: s.id, action: "SUPPORT_DEBUT", motif, details: `En tant que ${cible.name} (${m.role}), ${duree} min, ${mode}` });
  await journalEntreprise(org.id, d.admin.id, `${nom} (plateforme Battlefield)`, s.id, `Session support ouverte par ${nom} en tant que ${cible.name} — ${duree} min, ${mode} — motif : ${motif}`);
  return { sessionId: s.id, expireLe };
}

/**
 * Validation au moment de basculer le jeton (callback jwt d'auth.ts) : la session appartient à `adminUid`, n'est ni
 * terminée ni expirée, l'admin est TOUJOURS SUPER_ADMIN de la plateforme et la cible toujours membre active.
 */
export async function cibleDeSession(sessionId: string, adminUid: string, maintenant = new Date(), db: PrismaClient = prisma): Promise<CibleSupport | null> {
  const s = await db.platformSession.findUnique({ where: { id: sessionId } });
  if (!s || s.type !== "SUPPORT" || s.adminUserId !== adminUid || !s.orgCibleId || !s.cibleUserId || !sessionValide(s, maintenant)) return null;
  const admin = await db.user.findUnique({ where: { id: adminUid }, select: { name: true, active: true, platformRole: true } });
  if (!admin?.active || admin.platformRole !== "SUPER_ADMIN") return null;
  const [cible, m, org] = await Promise.all([
    db.user.findUnique({ where: { id: s.cibleUserId }, select: { id: true, name: true, email: true, active: true, platformRole: true } }),
    db.membership.findUnique({ where: { userId_organizationId: { userId: s.cibleUserId, organizationId: s.orgCibleId } }, select: { actif: true, role: true } }),
    db.organization.findUnique({ where: { id: s.orgCibleId }, select: { id: true, nom: true, estOperateur: true, statut: true } }),
  ]);
  if (!cible?.active || cible.platformRole || !m?.actif || m.role === "SOUS_TRAITANT" || !org || org.estOperateur || org.statut === "SUSPENDUE" || org.statut === "FERMEE") return null;
  return {
    sessionId: s.id,
    expireLe: s.expireLe,
    lectureSeule: s.lectureSeule,
    cible: { id: cible.id, nom: cible.name, courriel: cible.email, role: m.role },
    organisation: { id: org.id, nom: org.nom },
    reelNom: admin.name,
  };
}

/** Fin de session (demandée ou constatée après l'expiration). Idempotente. */
export async function terminerSupport(sessionId: string, reel: { id: string; name?: string | null }, maintenant = new Date()): Promise<boolean> {
  const s = await prisma.platformSession.findUnique({ where: { id: sessionId } });
  if (!s || s.type !== "SUPPORT" || s.adminUserId !== reel.id) return false;
  if (s.finLe) return true;
  const fin = s.expireLe < maintenant ? s.expireLe : maintenant;
  const n = await prisma.platformSession.updateMany({ where: { id: s.id, finLe: null }, data: { finLe: fin } });
  if (n.count === 1 && s.orgCibleId) {
    const nom = reel.name ?? "—";
    await journaliserPlateformeAuMieux({ admin: reel, orgCibleId: s.orgCibleId, ressource: "session-support", ressourceId: s.id, action: "SUPPORT_FIN" });
    await journalEntreprise(s.orgCibleId, reel.id, `${nom} (plateforme Battlefield)`, s.id, `Session support terminée par ${nom}`).catch(ignorerErreur("console.support"));
  }
  return true;
}

/** Sessions support expirées sans fin inscrite : inscrites terminées (au chargement de la console). */
export async function cloreSupportsExpires(maintenant = new Date()): Promise<number> {
  const expirees = await prisma.platformSession.findMany({ where: { type: "SUPPORT", finLe: null, expireLe: { lt: maintenant } }, select: { id: true, adminUserId: true } });
  let n = 0;
  for (const s of expirees) {
    const admin = await prisma.user.findUnique({ where: { id: s.adminUserId }, select: { id: true, name: true } });
    if (admin && (await terminerSupport(s.id, admin, maintenant))) n++;
  }
  return n;
}
