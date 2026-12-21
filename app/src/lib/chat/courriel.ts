import { ignorerErreur, journal } from "@/lib/journal";
import { Prisma } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { sendEmail } from "@/lib/gmail";
import { boiteConnectee, estOperatrice } from "@/lib/courriel/boite";
import { urlApp } from "@/lib/config/url-app";

/**
 * Courriel « message non lu » : passé 30 min, une personne qui n'a pas lu un message PRIVÉ (ou une
 * mention) reçoit UN courriel par conversation, puis plus rien tant qu'elle n'a pas lu. Le courriel
 * ne contient AUCUN texte de message (seulement qui, combien, et le lien). Appelé par le worker
 * (cron hôte, toutes les 2 min).
 *
 * Multi-entreprise (étape 7, lot 1) : une organisation par appel (par défaut l'organisation active,
 * getOrgId()). T7.10 (jobs par organisation) : appeler une fois par organisation.
 */
const DELAI_MIN = 30;
const PAR_PASSAGE = 20;

interface Ligne { canalId: string; userId: string; nb: bigint; auteurs: string[]; courrielLe: Date | null }

export async function courrielsChatNonLus(maintenant = new Date(), orgId?: string): Promise<number> {
  const organizationId = orgId ?? (await getOrgId());
  // Boîte courriel par organisation : une entreprise (non opératrice) sans boîte connectée n'envoie rien.
  if (!estOperatrice(organizationId) && !(await boiteConnectee(organizationId))) return 0;
  const db = prismaPourOrg(prisma, organizationId);
  const seuil = new Date(maintenant.getTime() - DELAI_MIN * 60_000);
  const lignes = await sqlOrg(organizationId).$queryRaw<Ligne[]>(Prisma.sql`
    SELECT m."canalId", m."userId", m."courrielLe", count(DISTINCT msg.id) AS nb, array_agg(DISTINCT msg."auteurId") AS auteurs
    FROM "ChatMembre" m
    JOIN "ChatCanal" c ON c.id = m."canalId" AND c."organizationId" = m."organizationId" AND c."archiveLe" IS NULL
    JOIN "User" u ON u.id = m."userId" AND u.active
    JOIN "ChatMessage" msg
      ON msg."canalId" = m."canalId"
     AND msg."organizationId" = m."organizationId"
     AND msg."createdAt" > COALESCE(m."luJusqua", m."createdAt")
     AND msg."supprimeLe" IS NULL
     AND msg."auteurId" IS DISTINCT FROM m."userId"
    LEFT JOIN "ChatMention" men ON men."messageId" = msg.id AND men."userId" = m."userId" AND men."organizationId" = m."organizationId"
    WHERE m."organizationId" = ${organizationId}
      AND ((c.type = 'PRIVE' AND NOT m.sourdine AND msg."parentId" IS NULL) OR men."userId" IS NOT NULL)
    GROUP BY m."canalId", m."userId", m."courrielLe", m."luJusqua"
    HAVING min(msg."createdAt") < ${seuil}
       AND (m."courrielLe" IS NULL OR m."courrielLe" < COALESCE(m."luJusqua", 'epoch'::timestamp))
    LIMIT ${PAR_PASSAGE}`);
  if (lignes.length === 0) return 0;

  const ids = new Set(lignes.flatMap((l) => [l.userId, ...l.auteurs.filter(Boolean)]));
  const users = new Map((await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u]));
  const canaux = new Map((await db.chatCanal.findMany({ where: { id: { in: lignes.map((l) => l.canalId) } }, select: { id: true, type: true, nom: true } })).map((c) => [c.id, c]));
  const base = urlApp();

  let envoyes = 0;
  for (const l of lignes) {
    const dest = users.get(l.userId);
    const canal = canaux.get(l.canalId);
    if (!dest?.email || !canal) continue;
    const de = l.auteurs.map((a) => users.get(a)?.name).filter(Boolean).join(", ") || "l'équipe";
    const nb = Number(l.nb);
    const ou = canal.type === "PRIVE" ? `votre conversation avec ${de}` : `#${canal.nom}`;
    const sujet = `${nb} message${nb > 1 ? "s" : ""} non lu${nb > 1 ? "s" : ""} — ${canal.type === "PRIVE" ? de : `#${canal.nom}`}`;
    const lien = `${base}/chat?c=${encodeURIComponent(l.canalId)}`;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    // Réserver AVANT d'envoyer (L2B-40) : deux passages simultanés du worker lisaient la même ligne et envoyaient deux
    // courriels. Seul celui qui pose courrielLe (même condition que la requête) envoie ; l'autre passe son tour.
    const reserve = await sqlOrg(organizationId).$executeRaw`
      UPDATE "ChatMembre" SET "courrielLe" = ${maintenant}
       WHERE "organizationId" = ${organizationId} AND "canalId" = ${l.canalId} AND "userId" = ${l.userId}
         AND ("courrielLe" IS NULL OR "courrielLe" < COALESCE("luJusqua", 'epoch'::timestamp))`;
    if (reserve === 0) continue;
    try {
      await sendEmail({
        to: dest.email,
        subject: `Battlefield — ${sujet}`,
        text: `Bonjour ${dest.name},\n\nVous avez ${nb} message${nb > 1 ? "s" : ""} non lu${nb > 1 ? "s" : ""} dans ${ou} (de ${de}).\n\nLire : ${lien}\n\n— Battlefield Management`,
        html: `<p>Bonjour ${esc(dest.name)},</p><p>Vous avez <strong>${nb} message${nb > 1 ? "s" : ""} non lu${nb > 1 ? "s" : ""}</strong> dans ${esc(ou)} (de ${esc(de)}).</p><p><a href="${esc(lien)}">Ouvrir le chat</a></p><p style="color:#888">— Battlefield Management</p>`,
        envoi: { categorie: "INTERNE", automatique: true, source: "messages non lus du chat" },
      });
      envoyes++;
    } catch (e) {
      journal.error("[chat] courriel non lu échoué :", (e as Error).message);
      // Envoi raté : la réservation est rendue pour réessayer au prochain passage.
      await db.chatMembre
        .update({ where: { canalId_userId: { canalId: l.canalId, userId: l.userId } }, data: { courrielLe: l.courrielLe } })
        .catch(ignorerErreur("chat"));
      break; // Gmail indisponible : on réessaiera au prochain passage.
    }
  }
  return envoyes;
}
