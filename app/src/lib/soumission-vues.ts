/**
 * Ouvertures du lien de soumission par le client (page publique /soumission/[id]/[sig]).
 * Comptées depuis le navigateur (pas au rendu du serveur) : les aperçus de liens (iMessage, Gmail, Facebook) et les
 * robots ne comptent pas. Une ouverture = un navigateur ; le même navigateur dans les 30 min = la même ouverture.
 * L'équipe connectée au CRM ne compte jamais (vérifié par la route).
 */
import { createHash } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { appareilDe } from "@/lib/rencontre/video";
import { ignorerErreur } from "@/lib/journal";

export const FENETRE_MEME_OUVERTURE_MS = 30 * 60 * 1000;

const ROBOTS = /bot|crawl|spider|preview|facebookexternalhit|slurp|headless|lighthouse|curl|wget|python|node-fetch|axios|whatsapp|telegram|discord|skype|google-?image|googleother/i;

export function estRobot(userAgent: string | null): boolean {
  const ua = userAgent ?? "";
  return !ua || ROBOTS.test(ua);
}

/** Empreinte courte du User-Agent : regroupe les rechargements d'un même navigateur (jamais l'IP). */
export function empreinteNavigateur(userAgent: string | null): string {
  return createHash("sha256").update(userAgent ?? "").digest("hex").slice(0, 16);
}

/** Enregistre une ouverture (contexte : organisation de la soumission). Renvoie false si déjà comptée récemment. */
export async function enregistrerVueSoumission(quoteId: string, userAgent: string | null, maintenant = new Date()): Promise<boolean> {
  const db = (await prismaOrg()).db;
  const navigateur = empreinteNavigateur(userAgent);
  const orgId = await getOrgId();
  // L2A-31 : deux requêtes simultanées du même navigateur (rechargement, double montage) ne comptent qu'une ouverture.
  // Verrou transactionnel PostgreSQL sur (soumission, navigateur) autour de la lecture et de l'écriture.
  const comptee = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vue-soumission:${quoteId}:${navigateur}`}))`;
    const recente = await tx.vueSoumission.findFirst({
      where: { quoteId, navigateur, createdAt: { gte: new Date(maintenant.getTime() - FENETRE_MEME_OUVERTURE_MS) } },
      select: { id: true },
    });
    if (recente) return false;
    await tx.vueSoumission.create({ data: { organizationId: orgId, quoteId, appareil: appareilDe(userAgent), navigateur } });
    return true;
  });
  if (!comptee) return false;
  // Soumission → signature : 2e ouverture sans signature = tâche « appeler » tout de suite (au mieux, jamais bloquant).
  // Soumission déjà signée (ou plus envoyée) : rien à recalculer.
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { status: true, signedAt: true } }).catch(() => null);
  if (q && q.status === "ENVOYE" && !q.signedAt) {
    await import("@/lib/soumissions/a-signer").then((m) => m.surOuvertureSoumission(orgId, quoteId, maintenant)).catch(ignorerErreur("signature"));
  }
  return true;
}

export interface ResumeVuesSoumission {
  nombre: number;
  premiere: Date | null;
  derniere: Date | null;
  vues: { date: Date; appareil: string | null }[];
}

export async function resumeVuesSoumission(quoteId: string): Promise<ResumeVuesSoumission> {
  const vues = await (await prismaOrg()).db.vueSoumission.findMany({ where: { quoteId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, appareil: true } });
  return {
    nombre: vues.length,
    premiere: vues[vues.length - 1]?.createdAt ?? null,
    derniere: vues[0]?.createdAt ?? null,
    vues: vues.map((v) => ({ date: v.createdAt, appareil: v.appareil })),
  };
}

/** Ouvertures par soumission (fiche du lead) : nombre, dernière fois et appareil de la dernière. */
export async function vuesParSoumission(quoteIds: string[]): Promise<Map<string, { nombre: number; derniere: Date; appareil: string | null }>> {
  const m = new Map<string, { nombre: number; derniere: Date; appareil: string | null }>();
  if (quoteIds.length === 0) return m;
  const vues = await (await prismaOrg()).db.vueSoumission.findMany({ where: { quoteId: { in: quoteIds } }, orderBy: { createdAt: "desc" }, select: { quoteId: true, createdAt: true, appareil: true } });
  for (const v of vues) {
    const r = m.get(v.quoteId);
    if (r) r.nombre++;
    else m.set(v.quoteId, { nombre: 1, derniere: v.createdAt, appareil: v.appareil });
  }
  return m;
}
