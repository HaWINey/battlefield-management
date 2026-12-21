import { EQUIPE } from "@/lib/equipe";
import { journal, ignorerErreur } from "@/lib/journal";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Prisma, type ChatCanalType, type Role } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";
import { nouvelleCle, stockage } from "@/lib/storage";
import { extractTakenAt } from "@/lib/exif";
import { classifyDocument } from "@/lib/doc-classify";
import { emettre } from "./bus";
import { notifierPush } from "./push";
import { estEmoji, mentionsDe, nettoyerTexte, nomCanal, PJ_MAX, SUJET_MAX } from "./texte";

/**
 * Chat d'équipe — toutes les opérations, avec leurs contrôles d'accès. On ne voit, lit ou écrit
 * QUE dans un canal dont on est membre. Le bureau peut parcourir et rejoindre les canaux ;
 * le terrain n'entre dans un canal que si quelqu'un l'y ajoute. #général : tout le monde, toujours.
 *
 * Multi-entreprise (étape 7, lot 1) : tout se passe dans l'organisation de `moi.orgId` (client
 * prismaPourOrg) ; les personnes listées ou ajoutées sont les membres actifs de cette organisation.
 * Écritures imbriquées (membres, pièces jointes, mentions) : organizationId écrit ici.
 */

export class ErreurChat extends Error {
  constructor(public statut: number, message: string) {
    super(message);
  }
}

export interface Moi {
  id: string;
  role: Role;
  /** Organisation active (getOrgId() tant que T7.9 n'existe pas). */
  orgId: string;
}

const db = (moi: Pick<Moi, "orgId">) => prismaPourOrg(prisma, moi.orgId);

const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];
const estBureau = (u: Moi) => BUREAU.includes(u.role);
const estAdmin = (u: Moi) => u.role === "SUPERADMIN" || u.role === "ADMIN";
export const GENERAL = "général";
const MAX_PJ_OCTETS = 95 * 1024 * 1024;
const PAGE = 50;

/** Compte encore actif ? (la session JWT survit à une désactivation : on vérifie en base.) */
export async function moiActif(id: string): Promise<Moi | null> {
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, active: true } });
  return u?.active ? { id: u.id, role: u.role, orgId: await getOrgId() } : null;
}

async function membresDe(moi: Moi, canalId: string) {
  return (await db(moi).chatMembre.findMany({ where: { canalId }, select: { userId: true, sourdine: true } }));
}

async function exigerMembre(moi: Moi, canalId: string) {
  const m = await db(moi).chatMembre.findUnique({
    where: { canalId_userId: { canalId, userId: moi.id } },
    include: { canal: true },
  });
  if (!m) throw new ErreurChat(404, "Conversation introuvable.");
  return m;
}

// ── #général : créé au premier passage, tous les comptes actifs y sont ─────────────────────

async function assurerGeneral(moi: Moi) {
  const organizationId = moi.orgId;
  await db(moi).$transaction(async (tx) => {
    // Un #général par organisation : verrou propre à l'organisation.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chat:general:' || ${organizationId}))`;
    let g = await tx.chatCanal.findFirst({ where: { type: "CANAL", nom: GENERAL, archiveLe: null }, select: { id: true } });
    if (!g) g = await tx.chatCanal.create({ data: { organizationId, type: "CANAL", nom: GENERAL, sujet: "Toute l'équipe", creeParId: moi.id }, select: { id: true } });
    // TOUS les comptes actifs de l'organisation (pas seulement moi) : une @mention dans #général
    // doit joindre aussi quelqu'un qui n'a jamais ouvert le chat.
    const actifs = await tx.user.findMany({ where: { active: true, ...EQUIPE, ...membreDe(organizationId) }, select: { id: true } });
    await tx.chatMembre.createMany({ data: actifs.map((u) => ({ organizationId, canalId: g!.id, userId: u.id })), skipDuplicates: true });
  });
}

// ── État : canaux, non-lus, utilisateurs ────────────────────────────────────────────────────

export interface CanalVue {
  id: string;
  type: ChatCanalType;
  nom: string | null;
  sujet: string | null;
  membres: string[];
  sourdine: boolean;
  nonLus: number;
  mentions: number;
  dernierMessageLe: string | null;
  general: boolean;
  creeParId: string | null;
}

async function compteurs(moi: Moi) {
  const r = await sqlOrg(moi.orgId).$queryRaw<{ canalId: string; nonlus: bigint; mentions: bigint }[]>`
    SELECT m."canalId",
           count(msg.id) FILTER (WHERE msg."parentId" IS NULL) AS nonlus,
           count(men."userId") AS mentions
    FROM "ChatMembre" m
    LEFT JOIN "ChatMessage" msg
      ON msg."canalId" = m."canalId"
     AND msg."organizationId" = m."organizationId"
     AND msg."createdAt" > COALESCE(m."luJusqua", m."createdAt")
     AND msg."supprimeLe" IS NULL
     AND msg."auteurId" IS DISTINCT FROM m."userId"
    LEFT JOIN "ChatMention" men ON men."messageId" = msg.id AND men."userId" = m."userId" AND men."organizationId" = m."organizationId"
    WHERE m."userId" = ${moi.id} AND m."organizationId" = ${moi.orgId}
    GROUP BY m."canalId"`;
  return new Map(r.map((x) => [x.canalId, { nonLus: Number(x.nonlus), mentions: Number(x.mentions) }]));
}

/** Pastille du menu : messages privés non lus + mentions (canaux en sourdine : mentions seulement). */
export function totalPastille(canaux: Pick<CanalVue, "type" | "nonLus" | "mentions">[]) {
  return canaux.reduce((s, c) => s + (c.type === "PRIVE" ? c.nonLus : c.mentions), 0);
}

export async function etat(moi: Moi) {
  await assurerGeneral(moi);
  const [adhesions, cpt, utilisateurs] = await Promise.all([
    db(moi).chatMembre.findMany({
      where: { userId: moi.id, canal: { archiveLe: null } },
      select: { sourdine: true, canal: { select: { id: true, type: true, nom: true, sujet: true, dernierMessageLe: true, creeParId: true, membres: { select: { userId: true } } } } },
    }),
    compteurs(moi),
    prisma.user.findMany({ where: { active: true, ...EQUIPE, ...membreDe(moi.orgId) }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
  ]);
  const canaux: CanalVue[] = adhesions.map(({ canal: c, sourdine }) => {
    const n = cpt.get(c.id) ?? { nonLus: 0, mentions: 0 };
    return {
      id: c.id, type: c.type, nom: c.nom, sujet: c.sujet, sourdine, creeParId: c.creeParId,
      membres: c.membres.map((m) => m.userId),
      nonLus: n.nonLus, mentions: n.mentions,
      dernierMessageLe: c.dernierMessageLe?.toISOString() ?? null,
      general: c.type === "CANAL" && c.nom === GENERAL,
    };
  });
  return { moi: moi.id, bureau: estBureau(moi), admin: estAdmin(moi), utilisateurs, canaux, total: totalPastille(canaux) };
}

/** Pastille seule (chaque page du CRM la demande à chaque événement : requête légère). */
export async function pastille(moi: Moi) {
  const [cpt, adh] = await Promise.all([
    compteurs(moi),
    db(moi).chatMembre.findMany({ where: { userId: moi.id, canal: { archiveLe: null } }, select: { canalId: true, canal: { select: { type: true } } } }),
  ]);
  return totalPastille(adh.map((a) => ({ type: a.canal.type, ...(cpt.get(a.canalId) ?? { nonLus: 0, mentions: 0 }) })));
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────

const selMessage = {
  id: true, canalId: true, texte: true, parentId: true, nbReponses: true, derniereReponseLe: true,
  modifieLe: true, supprimeLe: true, createdAt: true,
  auteur: { select: { id: true, name: true } },
  piecesJointes: { select: { document: { select: { id: true, nom: true, type: true, taille: true } } } },
  reactions: { select: { emoji: true, userId: true }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.ChatMessageSelect;

export interface MessageVue {
  id: string;
  canalId: string;
  auteur: { id: string; name: string } | null;
  texte: string;
  parentId: string | null;
  nbReponses: number;
  derniereReponseLe: string | null;
  modifie: boolean;
  supprime: boolean;
  createdAt: string;
  pj: { id: string; nom: string; type: string | null; taille: number | null }[];
  reactions: { emoji: string; userIds: string[] }[];
}

function vue(m: Prisma.ChatMessageGetPayload<{ select: typeof selMessage }>): MessageVue {
  const supprime = !!m.supprimeLe;
  const reac = new Map<string, string[]>();
  if (!supprime) for (const r of m.reactions) reac.set(r.emoji, [...(reac.get(r.emoji) ?? []), r.userId]);
  return {
    id: m.id, canalId: m.canalId, auteur: m.auteur, parentId: m.parentId,
    texte: supprime ? "" : m.texte,
    nbReponses: m.nbReponses, derniereReponseLe: m.derniereReponseLe?.toISOString() ?? null,
    modifie: !!m.modifieLe, supprime, createdAt: m.createdAt.toISOString(),
    pj: supprime ? [] : m.piecesJointes.map((p) => p.document),
    reactions: [...reac].map(([emoji, userIds]) => ({ emoji, userIds })),
  };
}

export async function unMessage(moi: Moi, messageId: string): Promise<MessageVue> {
  const m = await db(moi).chatMessage.findUnique({ where: { id: messageId }, select: selMessage });
  if (!m) throw new ErreurChat(404, "Message introuvable.");
  await exigerMembre(moi, m.canalId);
  return vue(m);
}

/** Messages principaux d'un canal (50 par page, du plus ancien au plus récent) ou un fil complet. */
export async function messages(moi: Moi, canalId: string, opts: { avant?: string | null; fil?: string | null }) {
  await exigerMembre(moi, canalId);
  if (opts.fil) {
    const parent = await db(moi).chatMessage.findFirst({ where: { id: opts.fil, canalId, parentId: null }, select: selMessage });
    if (!parent) throw new ErreurChat(404, "Fil introuvable.");
    const rep = await db(moi).chatMessage.findMany({ where: { parentId: parent.id }, select: selMessage, orderBy: { createdAt: "asc" }, take: 1000 });
    return { parent: vue(parent), messages: rep.map(vue), plusAnciens: false };
  }
  const avant = opts.avant ? new Date(opts.avant) : null;
  if (avant && isNaN(avant.getTime())) throw new ErreurChat(400, "Date invalide.");
  const r = await db(moi).chatMessage.findMany({
    where: { canalId, parentId: null, ...(avant ? { createdAt: { lt: avant } } : {}) },
    select: selMessage, orderBy: { createdAt: "desc" }, take: PAGE + 1,
  });
  return { parent: null, messages: r.slice(0, PAGE).reverse().map(vue), plusAnciens: r.length > PAGE };
}

export async function envoyer(moi: Moi, canalId: string, entree: { texte: unknown; parentId?: string | null; fichiers: File[] }) {
  const { canal } = await exigerMembre(moi, canalId);
  if (canal.archiveLe) throw new ErreurChat(409, "Ce canal est archivé.");
  const texte = nettoyerTexte(entree.texte ?? "");
  if (texte === null) throw new ErreurChat(400, "Message trop long (8 000 caractères au maximum).");
  const fichiers = entree.fichiers.filter((f) => f.size > 0);
  if (!texte && fichiers.length === 0) throw new ErreurChat(400, "Message vide.");
  if (fichiers.length > PJ_MAX) throw new ErreurChat(400, `${PJ_MAX} fichiers au maximum par message.`);
  if (fichiers.reduce((s, f) => s + f.size, 0) > MAX_PJ_OCTETS) throw new ErreurChat(413, "Fichiers trop lourds (95 Mo en tout au maximum).");

  let parentId: string | null = null;
  if (entree.parentId) {
    const p = await db(moi).chatMessage.findFirst({ where: { id: entree.parentId, canalId, parentId: null }, select: { id: true } });
    if (!p) throw new ErreurChat(404, "Fil introuvable.");
    parentId = p.id;
  }

  const membres = await membresDe(moi, canalId);
  const idsMembres = new Set(membres.map((m) => m.userId));
  const mentionnes = mentionsDe(texte).filter((id) => idsMembres.has(id) && id !== moi.id);

  // Fichiers écrits AVANT la transaction ; effacés si elle échoue (aucun fichier orphelin).
  const st = stockage(moi.orgId);
  const ecrits: { f: File; nomInterne: string; octets: Buffer }[] = [];
  try {
    for (const f of fichiers) {
      const nomInterne = await nouvelleCle(`${randomUUID()}${path.extname(f.name).slice(0, 12)}`, moi.orgId);
      const octets = Buffer.from(await f.arrayBuffer());
      await st.put(nomInterne, octets, f.type || null, { sansEcrasement: true });
      ecrits.push({ f, nomInterne, octets });
    }
    const maintenant = new Date();
    const organizationId = moi.orgId;
    const id = await db(moi).$transaction(async (tx) => {
      const docs = [];
      for (const { f, nomInterne, octets } of ecrits) {
        docs.push(await tx.document.create({
          data: {
            organizationId,
            nom: f.name.slice(0, 200) || "fichier", cheminFichier: nomInterne, type: f.type || null, taille: octets.length,
            categorie: classifyDocument(f.name, f.type || null),
            prisLe: f.type?.startsWith("image/") ? await extractTakenAt(octets) : null,
            uploadedById: moi.id,
          },
          select: { id: true },
        }));
      }
      const msg = await tx.chatMessage.create({
        data: {
          organizationId, canalId, auteurId: moi.id, texte, parentId, createdAt: maintenant,
          piecesJointes: { create: docs.map((d) => ({ organizationId, documentId: d.id })) },
          mentions: { create: mentionnes.map((userId) => ({ organizationId, userId })) },
        },
        select: { id: true },
      });
      if (parentId) await tx.chatMessage.update({ where: { id: parentId }, data: { nbReponses: { increment: 1 }, derniereReponseLe: maintenant } });
      else await tx.chatCanal.update({ where: { id: canalId }, data: { dernierMessageLe: maintenant } });
      // Écrire, c'est avoir lu ce qui précède.
      await tx.chatMembre.update({ where: { canalId_userId: { canalId, userId: moi.id } }, data: { luJusqua: maintenant } });
      return msg.id;
    });

    emettre(idsMembres, { t: "message", canalId, messageId: id, parentId, auteurId: moi.id });
    if (parentId) emettre(idsMembres, { t: "maj", canalId, messageId: parentId });

    // Notifications : message privé → les autres membres (sauf sourdine) ; mention → toujours.
    const cibles = new Set(mentionnes);
    if (canal.type === "PRIVE") for (const m of membres) if (m.userId !== moi.id && !m.sourdine) cibles.add(m.userId);
    if (cibles.size) notifierPush([...cibles]).catch((e) => journal.error("[chat] push :", e));
    return unMessage(moi, id);
  } catch (e) {
    await Promise.all(ecrits.map((x) => st.delete(x.nomInterne).catch(ignorerErreur("chat/service"))));
    throw e;
  }
}

async function messageModifiable(moi: Moi, messageId: string, suppression: boolean) {
  const m = await db(moi).chatMessage.findUnique({ where: { id: messageId }, select: { id: true, canalId: true, auteurId: true, supprimeLe: true, _count: { select: { piecesJointes: true } } } });
  if (!m || m.supprimeLe) throw new ErreurChat(404, "Message introuvable.");
  await exigerMembre(moi, m.canalId);
  if (m.auteurId !== moi.id && !(suppression && estAdmin(moi))) throw new ErreurChat(403, "Seul l'auteur peut faire ça.");
  return m;
}

export async function modifier(moi: Moi, messageId: string, texteBrut: unknown) {
  const m = await messageModifiable(moi, messageId, false);
  const texte = nettoyerTexte(texteBrut);
  if (texte === null) throw new ErreurChat(400, "Message trop long.");
  if (!texte && m._count.piecesJointes === 0) throw new ErreurChat(400, "Message vide : supprimez-le plutôt.");
  const ids = new Set((await membresDe(moi, m.canalId)).map((x) => x.userId));
  const mentionnes = mentionsDe(texte).filter((id) => ids.has(id) && id !== moi.id);
  const d = db(moi);
  await d.$transaction([
    d.chatMention.deleteMany({ where: { messageId } }),
    d.chatMessage.update({ where: { id: messageId }, data: { texte, modifieLe: new Date(), mentions: { create: mentionnes.map((userId) => ({ organizationId: moi.orgId, userId })) } } }),
  ]);
  emettre(ids, { t: "maj", canalId: m.canalId, messageId });
  return unMessage(moi, messageId);
}

/** Suppression « douce » : le message devient « Message supprimé » (les réponses de son fil restent). */
export async function supprimer(moi: Moi, messageId: string) {
  const m = await messageModifiable(moi, messageId, true);
  const d = db(moi);
  await d.$transaction([
    d.chatMention.deleteMany({ where: { messageId } }),
    d.chatReaction.deleteMany({ where: { messageId } }),
    d.chatMessage.update({ where: { id: messageId }, data: { texte: "", supprimeLe: new Date() } }),
  ]);
  emettre((await membresDe(moi, m.canalId)).map((x) => x.userId), { t: "maj", canalId: m.canalId, messageId });
}

export async function reagir(moi: Moi, messageId: string, emoji: unknown) {
  if (!estEmoji(emoji)) throw new ErreurChat(400, "Réaction inconnue.");
  const m = await db(moi).chatMessage.findUnique({ where: { id: messageId }, select: { canalId: true, supprimeLe: true } });
  if (!m || m.supprimeLe) throw new ErreurChat(404, "Message introuvable.");
  await exigerMembre(moi, m.canalId);
  const cle = { messageId_userId_emoji: { messageId, userId: moi.id, emoji } };
  const deja = await db(moi).chatReaction.findUnique({ where: cle, select: { emoji: true } });
  if (deja) await db(moi).chatReaction.delete({ where: cle });
  else await db(moi).chatReaction.create({ data: { organizationId: moi.orgId, messageId, userId: moi.id, emoji } });
  emettre((await membresDe(moi, m.canalId)).map((x) => x.userId), { t: "maj", canalId: m.canalId, messageId });
}

export async function marquerLu(moi: Moi, canalId: string) {
  await exigerMembre(moi, canalId);
  await db(moi).chatMembre.update({ where: { canalId_userId: { canalId, userId: moi.id } }, data: { luJusqua: new Date() } });
  emettre([moi.id], { t: "lu", canalId });
}

// ── Canaux et conversations privées ─────────────────────────────────────────────────────────

async function actifsParmi(moi: Moi, ids: unknown): Promise<string[]> {
  if (!Array.isArray(ids) || ids.length > 50 || ids.some((x) => typeof x !== "string")) throw new ErreurChat(400, "Liste de personnes invalide.");
  const r = await prisma.user.findMany({ where: { id: { in: ids as string[] }, active: true, ...EQUIPE, ...membreDe(moi.orgId) }, select: { id: true } });
  if (r.length !== new Set(ids as string[]).size) throw new ErreurChat(400, "Une des personnes choisies n'existe pas ou n'est plus active.");
  return r.map((u) => u.id);
}

function sujetPropre(s: unknown): string | null {
  if (s == null || s === "") return null;
  if (typeof s !== "string" || s.length > SUJET_MAX) throw new ErreurChat(400, `Sujet de ${SUJET_MAX} caractères au maximum.`);
  return s.trim() || null;
}

async function nomLibre(moi: Moi, nom: string, sauf?: string) {
  const deja = await db(moi).chatCanal.findFirst({ where: { type: "CANAL", nom, archiveLe: null, ...(sauf ? { id: { not: sauf } } : {}) }, select: { id: true } });
  if (deja) throw new ErreurChat(409, `Le canal #${nom} existe déjà.`);
}

export async function creerCanal(moi: Moi, entree: { nom: unknown; sujet?: unknown; membres?: unknown }) {
  const nom = nomCanal(entree.nom);
  if (!nom) throw new ErreurChat(400, "Nom de canal invalide (lettres, chiffres et tirets, 40 caractères au maximum).");
  await nomLibre(moi, nom);
  const ids = new Set([moi.id, ...(await actifsParmi(moi, entree.membres ?? []))]);
  const c = await db(moi).chatCanal.create({
    data: { organizationId: moi.orgId, type: "CANAL", nom, sujet: sujetPropre(entree.sujet), creeParId: moi.id, membres: { create: [...ids].map((userId) => ({ organizationId: moi.orgId, userId })) } },
    select: { id: true },
  });
  emettre(ids, { t: "canal", canalId: c.id });
  return c.id;
}

/** Conversation privée avec exactement ces personnes (2 à 9 en me comptant) : retrouvée si elle existe. */
export async function ouvrirPrive(moi: Moi, autres: unknown) {
  const ids = [...new Set([moi.id, ...(await actifsParmi(moi, autres))])].sort();
  if (ids.length < 2 || ids.length > 9) throw new ErreurChat(400, "Choisissez de 1 à 8 personnes.");
  const candidats = await db(moi).chatCanal.findMany({
    where: { type: "PRIVE", membres: { some: { userId: moi.id } } },
    select: { id: true, membres: { select: { userId: true } } },
  });
  const cle = ids.join(",");
  const trouve = candidats.find((c) => c.membres.map((m) => m.userId).sort().join(",") === cle);
  if (trouve) return trouve.id;
  const c = await db(moi).chatCanal.create({
    data: { organizationId: moi.orgId, type: "PRIVE", creeParId: moi.id, membres: { create: ids.map((userId) => ({ organizationId: moi.orgId, userId })) } },
    select: { id: true },
  });
  emettre(ids, { t: "canal", canalId: c.id });
  return c.id;
}

/** Canaux que le bureau peut rejoindre (le terrain : non). */
export async function parcourir(moi: Moi) {
  if (!estBureau(moi)) throw new ErreurChat(403, "Demandez à quelqu'un du bureau de vous ajouter au canal.");
  const r = await db(moi).chatCanal.findMany({
    where: { type: "CANAL", archiveLe: null },
    select: { id: true, nom: true, sujet: true, _count: { select: { membres: true } }, membres: { where: { userId: moi.id }, select: { userId: true } } },
    orderBy: { nom: "asc" },
  });
  return r.map((c) => ({ id: c.id, nom: c.nom, sujet: c.sujet, nbMembres: c._count.membres, membre: c.membres.length > 0 }));
}

export async function rejoindre(moi: Moi, canalId: string) {
  if (!estBureau(moi)) throw new ErreurChat(403, "Demandez à quelqu'un du bureau de vous ajouter au canal.");
  const c = await db(moi).chatCanal.findFirst({ where: { id: canalId, type: "CANAL", archiveLe: null }, select: { id: true } });
  if (!c) throw new ErreurChat(404, "Canal introuvable.");
  await db(moi).chatMembre.upsert({ where: { canalId_userId: { canalId, userId: moi.id } }, create: { organizationId: moi.orgId, canalId, userId: moi.id }, update: {} });
  emettre((await membresDe(moi, canalId)).map((m) => m.userId), { t: "canal", canalId });
}

export async function ajouterMembres(moi: Moi, canalId: string, ids: unknown) {
  const { canal } = await exigerMembre(moi, canalId);
  if (canal.type !== "CANAL") throw new ErreurChat(400, "Pour ajouter quelqu'un à une conversation privée, ouvrez-en une nouvelle avec tout le monde.");
  const nouveaux = await actifsParmi(moi, ids);
  await db(moi).chatMembre.createMany({ data: nouveaux.map((userId) => ({ organizationId: moi.orgId, canalId, userId })), skipDuplicates: true });
  emettre((await membresDe(moi, canalId)).map((m) => m.userId), { t: "canal", canalId });
}

export async function quitter(moi: Moi, canalId: string) {
  const { canal } = await exigerMembre(moi, canalId);
  if (canal.type !== "CANAL") throw new ErreurChat(400, "On ne quitte pas une conversation privée (mettez-la en sourdine).");
  if (canal.nom === GENERAL) throw new ErreurChat(400, "#général réunit toute l'équipe : on ne peut pas le quitter.");
  const restants = (await membresDe(moi, canalId)).map((m) => m.userId);
  await db(moi).chatMembre.delete({ where: { canalId_userId: { canalId, userId: moi.id } } });
  emettre(restants, { t: "canal", canalId });
}

export async function reglerCanal(moi: Moi, canalId: string, entree: { nom?: unknown; sujet?: unknown; sourdine?: unknown; archiver?: unknown }) {
  const { canal } = await exigerMembre(moi, canalId);
  if (typeof entree.sourdine === "boolean") {
    await db(moi).chatMembre.update({ where: { canalId_userId: { canalId, userId: moi.id } }, data: { sourdine: entree.sourdine } });
    emettre([moi.id], { t: "canal", canalId });
  }
  const data: Prisma.ChatCanalUpdateInput = {};
  if (entree.nom !== undefined || entree.archiver === true) {
    if (canal.type !== "CANAL") throw new ErreurChat(400, "Une conversation privée n'a pas de nom.");
    if (canal.nom === GENERAL) throw new ErreurChat(400, "#général ne se renomme pas et ne s'archive pas.");
  }
  if (entree.nom !== undefined) {
    const nom = nomCanal(entree.nom);
    if (!nom) throw new ErreurChat(400, "Nom de canal invalide.");
    await nomLibre(moi, nom, canalId);
    data.nom = nom;
  }
  if (entree.sujet !== undefined) data.sujet = sujetPropre(entree.sujet);
  if (entree.archiver === true) {
    if (canal.creeParId !== moi.id && !estAdmin(moi)) throw new ErreurChat(403, "Seuls la personne qui a créé le canal et les administrateurs peuvent l'archiver.");
    data.archiveLe = new Date();
  }
  if (Object.keys(data).length) {
    await db(moi).chatCanal.update({ where: { id: canalId }, data });
    emettre((await membresDe(moi, canalId)).map((m) => m.userId), { t: "canal", canalId });
  }
}
