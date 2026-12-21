/**
 * Canal de chantier : un canal du chat d'équipe par projet (Project.chatCanalId), créé à la demande. On y publie le
 * programme du jour, et l'équipe y pose ses questions et ses photos. Membres : le responsable du projet, les personnes
 * assignées aux tâches (comptes actifs de l'équipe) et la personne qui le crée. Le chat reste interne : un
 * sous-traitant (portail) n'y entre jamais.
 */
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { membreDe } from "@/lib/organisation/membres";
import { EQUIPE } from "@/lib/equipe";
import { journal } from "@/lib/journal";
import { emettre } from "./bus";
import { notifierPush } from "./push";
import { mentionsDe, nettoyerTexte, nomCanal, NOM_CANAL_MAX, SUJET_MAX, texteLisible } from "./texte";

/** Comptes actifs de l'équipe de l'entreprise parmi ces identifiants. */
async function comptesEquipe(orgId: string, ids: (string | null | undefined)[]): Promise<string[]> {
  const u = [...new Set(ids.filter((x): x is string => !!x))];
  if (!u.length) return [];
  return (await prisma.user.findMany({ where: { id: { in: u }, active: true, ...EQUIPE, ...membreDe(orgId) }, select: { id: true } })).map((x) => x.id);
}

/** Canal du projet (créé au besoin) ; ajoute les membres manquants. `membres` : comptes à y mettre en plus. */
export async function assurerCanalProjet(projectId: string, o: { creeParId?: string | null; membres?: (string | null)[] } = {}): Promise<{ canalId: string; nom: string; cree: boolean } | null> {
  const { db, orgId } = await prismaOrg();
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: {
      id: true, name: true, address: true, city: true, chatCanalId: true, responsableId: true,
      scheduleTasks: { select: { assignedToUserId: true, assignments: { select: { resource: { select: { userId: true } } } } } },
    },
  });
  if (!p) return null;
  const voulus = await comptesEquipe(orgId, [p.responsableId, o.creeParId, ...(o.membres ?? []), ...p.scheduleTasks.flatMap((t) => [t.assignedToUserId, ...t.assignments.map((a) => a.resource.userId)])]);
  let canal = p.chatCanalId ? await db.chatCanal.findUnique({ where: { id: p.chatCanalId }, select: { id: true, nom: true, archiveLe: true } }) : null;
  let cree = false;
  // Canal archivé avec le projet : on le ROUVRE (même conversation) plutôt que d'en créer un deuxième.
  if (canal?.archiveLe) {
    await db.chatCanal.update({ where: { id: canal.id }, data: { archiveLe: null } });
    canal = { ...canal, archiveLe: null };
  }
  if (!canal) {
    // Nom libre : « bertrand-roy », puis « bertrand-roy-2 »…
    const base = (nomCanal(p.name) ?? "chantier").slice(0, NOM_CANAL_MAX - 4).replace(/-$/, "");
    let nom = base;
    for (let n = 2; await db.chatCanal.findFirst({ where: { type: "CANAL", nom, archiveLe: null }, select: { id: true } }); n++) nom = `${base}-${n}`;
    const sujet = `Chantier : ${p.name}${p.address || p.city ? ` — ${[p.address, p.city].filter(Boolean).join(", ")}` : ""}`.slice(0, SUJET_MAX);
    canal = await db.chatCanal.create({ data: { organizationId: orgId, type: "CANAL", nom, sujet, creeParId: o.creeParId ?? null }, select: { id: true, nom: true, archiveLe: true } });
    await db.project.update({ where: { id: p.id }, data: { chatCanalId: canal.id } });
    cree = true;
  }
  if (voulus.length) {
    await db.chatMembre.createMany({ data: voulus.map((userId) => ({ organizationId: orgId, canalId: canal!.id, userId })), skipDuplicates: true });
    emettre(voulus, { t: "canal", canalId: canal.id });
  }
  return { canalId: canal.id, nom: canal.nom ?? "chantier", cree };
}

/**
 * Publie un message dans un canal au nom de `auteurId` (null = message automatique du CRM). Les personnes mentionnées
 * (`<@id>`, membres du canal) reçoivent une notification, comme pour un message écrit à la main.
 */
export async function publierDansCanal(canalId: string, texteBrut: string, auteurId: string | null): Promise<string | null> {
  const { db, orgId } = await prismaOrg();
  const texte = nettoyerTexte(texteBrut);
  if (!texte) return null;
  const membres = (await db.chatMembre.findMany({ where: { canalId }, select: { userId: true } })).map((m) => m.userId);
  const mentionnes = mentionsDe(texte).filter((id) => membres.includes(id) && id !== auteurId);
  const maintenant = new Date();
  const msg = await db.chatMessage.create({
    data: { organizationId: orgId, canalId, auteurId: auteurId && membres.includes(auteurId) ? auteurId : null, texte, createdAt: maintenant, mentions: { create: mentionnes.map((userId) => ({ organizationId: orgId, userId })) } },
    select: { id: true },
  });
  await db.chatCanal.update({ where: { id: canalId }, data: { dernierMessageLe: maintenant } });
  if (auteurId && membres.includes(auteurId)) await db.chatMembre.update({ where: { canalId_userId: { canalId, userId: auteurId } }, data: { luJusqua: maintenant } });
  emettre(membres, { t: "message", canalId, messageId: msg.id, parentId: null, auteurId });
  if (mentionnes.length) notifierPush(mentionnes).catch((e) => journal.error("[chat] push du canal de chantier :", e));
  return msg.id;
}

// ── Archive de la conversation d'un chantier : gardée pour relecture et comme donnée ─────────────────────────────

export interface MessageArchive {
  id: string;
  /** ISO. */
  le: string;
  auteur: string;
  /** Texte lisible (« @Nom » à la place des mentions). */
  texte: string;
  /** Réponse dans un fil : identifiant du message d'origine. */
  enReponseA: string | null;
  fichiers: { id: string; nom: string; image: boolean }[];
}

export interface ArchiveCanal {
  canalId: string;
  nom: string;
  archive: boolean;
  premierMessage: string | null;
  dernierMessage: string | null;
  nbMessages: number;
  participants: string[];
  messages: MessageArchive[];
}

/**
 * Conversation complète du canal d'un chantier, dans l'ordre, lisible sans être membre du canal (relecture depuis la
 * fiche du projet, export, connecteur). Les messages supprimés n'y sont pas. Rien n'est jamais effacé à l'archivage.
 */
export async function archiveCanalProjet(projectId: string, o: { max?: number } = {}): Promise<ArchiveCanal | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { chatCanalId: true } });
  if (!p?.chatCanalId) return null;
  const canal = await db.chatCanal.findUnique({ where: { id: p.chatCanalId }, select: { id: true, nom: true, archiveLe: true } });
  if (!canal) return null;
  const [total, bruts] = await Promise.all([
    db.chatMessage.count({ where: { canalId: canal.id, supprimeLe: null } }),
    db.chatMessage.findMany({
      where: { canalId: canal.id, supprimeLe: null }, orderBy: { createdAt: "asc" }, take: Math.min(o.max ?? 2000, 5000),
      select: { id: true, texte: true, createdAt: true, parentId: true, auteur: { select: { id: true, name: true } }, piecesJointes: { select: { document: { select: { id: true, nom: true, type: true } } } } },
    }),
  ]);
  const ids = [...new Set(bruts.flatMap((m) => mentionsDe(m.texte)))];
  const noms = new Map((ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const messages: MessageArchive[] = bruts.map((m) => ({
    id: m.id, le: m.createdAt.toISOString(), auteur: m.auteur?.name ?? "CRM (automatique)", texte: texteLisible(m.texte, noms), enReponseA: m.parentId,
    fichiers: m.piecesJointes.map((x) => ({ id: x.document.id, nom: x.document.nom, image: !!x.document.type?.startsWith("image/") })),
  }));
  return {
    canalId: canal.id, nom: canal.nom ?? "chantier", archive: !!canal.archiveLe, nbMessages: total,
    premierMessage: messages[0]?.le ?? null, dernierMessage: messages[messages.length - 1]?.le ?? null,
    participants: [...new Set(messages.map((m) => m.auteur))], messages,
  };
}

/**
 * Archive (ou rouvre) le canal d'un chantier : plus personne n'y écrit, il sort de la liste des canaux, et TOUTE la
 * conversation reste lisible depuis la fiche du projet. Appelé quand le projet est archivé / restauré.
 */
export async function archiverCanalProjet(projectId: string, archiver: boolean): Promise<boolean> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { chatCanalId: true } });
  if (!p?.chatCanalId) return false;
  const membres = (await db.chatMembre.findMany({ where: { canalId: p.chatCanalId }, select: { userId: true } })).map((m) => m.userId);
  await db.chatCanal.update({ where: { id: p.chatCanalId }, data: { archiveLe: archiver ? new Date() : null } });
  emettre(membres, { t: "canal", canalId: p.chatCanalId });
  return true;
}
