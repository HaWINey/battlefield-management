/**
 * Cloche des notifications du CRM (2026-12-13). UNE porte d'entrée : `notifier()`. Elle écrit une ligne par destinataire
 * (table Notification) et prévient ses onglets ouverts par le flux temps réel du chat (bus en mémoire, événement « notif »).
 * Ne lève jamais : une notification manquée ne doit casser ni un texto d'alerte ni une action.
 * Destinataires : des identifiants d'utilisateur, ou un groupe de l'organisation courante :
 *  - « admins » : SUPERADMIN et ADMIN actifs ; « bureau » : + OFFICE ; « proprietaire » : le propriétaire seulement.
 * Chaque personne peut couper des types (réglage d'organisation `cloche:coupes:<userId>`).
 */
import type { Role } from "@prisma/client";
import { journal } from "@/lib/journal";
import { emettre } from "@/lib/chat/bus";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe } from "@/lib/reglages";
import { hrefSur, lireTypesCoupes, type TypeNotif } from "./cloche-regles";

export type Destinataires = string[] | "admins" | "bureau" | "proprietaire";

const cleCoupes = (userId: string) => `cloche:coupes:${userId}`;
const COURRIEL_PROPRIETAIRE = process.env.NOTIFY_ADMIN_EMAIL ?? "";

async function resoudre(orgId: string, pour: Destinataires): Promise<string[]> {
  if (Array.isArray(pour)) {
    if (!pour.length) return [];
    // Seulement des membres actifs de CETTE organisation.
    const m = await prisma.membership.findMany({ where: { organizationId: orgId, userId: { in: pour }, user: { active: true } }, select: { userId: true } });
    return m.map((x) => x.userId);
  }
  const roles: Role[] = pour === "bureau" ? ["SUPERADMIN", "ADMIN", "OFFICE"] : ["SUPERADMIN", "ADMIN"];
  const m = await prisma.membership.findMany({
    where: { organizationId: orgId, role: { in: roles }, user: { active: true } },
    orderBy: { createdAt: "asc" }, select: { userId: true, user: { select: { email: true } } },
  });
  if (pour !== "proprietaire") return m.map((x) => x.userId);
  const proprio = m.find((x) => x.user.email?.toLowerCase() === COURRIEL_PROPRIETAIRE.toLowerCase()) ?? m[0];
  return proprio ? [proprio.userId] : [];
}

export interface NouvelleNotif {
  type: TypeNotif;
  titre: string;
  corps?: string | null;
  href?: string | null;
  pour: Destinataires;
  /** À ne pas notifier (l'auteur de l'action). */
  sauf?: string | null;
}

/** Crée la notification pour chaque destinataire de l'organisation courante. Rend le nombre de lignes créées. */
export async function notifier(n: NouvelleNotif): Promise<number> {
  try {
    const { db, orgId } = await prismaOrg();
    const ids = [...new Set(await resoudre(orgId, n.pour))].filter((id) => id !== n.sauf);
    if (!ids.length) return 0;
    const r = reglagesDe(orgId);
    const gardes: string[] = [];
    for (const id of ids) if (!lireTypesCoupes(await r.lire(cleCoupes(id))).includes(n.type)) gardes.push(id);
    if (!gardes.length) return 0;
    await db.notification.createMany({
      data: gardes.map((userId) => ({ organizationId: orgId, userId, type: n.type, titre: n.titre.slice(0, 160), corps: n.corps?.slice(0, 400) || null, href: hrefSur(n.href) })),
    });
    emettre(gardes, { t: "notif" });
    return gardes.length;
  } catch (e) {
    journal.warn("[cloche] notification non créée :", (e as Error).message);
    return 0;
  }
}

export interface NotifLue { id: string; type: string; titre: string; corps: string | null; href: string | null; lue: boolean; le: string }

export async function mesNotifications(userId: string, limite = 40): Promise<{ nonLues: number; liste: NotifLue[] }> {
  const { db } = await prismaOrg();
  const [nonLues, lignes] = await Promise.all([
    db.notification.count({ where: { userId, luLe: null } }),
    db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: Math.min(Math.max(limite, 1), 100) }),
  ]);
  return { nonLues, liste: lignes.map((l) => ({ id: l.id, type: l.type, titre: l.titre, corps: l.corps, href: l.href, lue: !!l.luLe, le: l.createdAt.toISOString() })) };
}

/** Marque lues les notifications de `userId` (toutes, ou celles de `ids`). Rend le nombre marqué. */
export async function marquerLues(userId: string, ids?: string[]): Promise<number> {
  const { db } = await prismaOrg();
  const r = await db.notification.updateMany({ where: { userId, luLe: null, ...(ids?.length ? { id: { in: ids } } : {}) }, data: { luLe: new Date() } });
  if (r.count) emettre([userId], { t: "notif" });
  return r.count;
}

export async function typesCoupes(userId: string): Promise<TypeNotif[]> {
  const { orgId } = await prismaOrg();
  return lireTypesCoupes(await reglagesDe(orgId).lire(cleCoupes(userId)));
}

export async function reglerTypesCoupes(userId: string, types: string[]): Promise<TypeNotif[]> {
  const { orgId } = await prismaOrg();
  const propres = lireTypesCoupes(JSON.stringify(types));
  await reglagesDe(orgId).ecrire(cleCoupes(userId), JSON.stringify(propres));
  return propres;
}

/** Ménage : les notifications LUES de plus de 60 jours sont retirées (appelé une fois par jour par le répartiteur). */
export async function purgerNotifications(maintenant = new Date()): Promise<number> {
  const { db } = await prismaOrg();
  const r = await db.notification.deleteMany({ where: { luLe: { lt: new Date(maintenant.getTime() - 60 * 86_400_000) } } });
  return r.count;
}
