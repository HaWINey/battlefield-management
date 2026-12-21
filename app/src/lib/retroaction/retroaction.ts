import { randomUUID } from "node:crypto";
import type { StatutFeedback } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { nouvelleCle, stockage } from "@/lib/storage";

/**
 * « Signaler un problème » (module 13 R26) : toutes les organisations, Exemple comprise. Message + page + capture
 * d'écran facultative (image rangée par lib/storage dans l'espace de l'organisation, « retroaction/<uuid>.<ext> » ;
 * pas de Document : rien n'apparaît dans les Documents de l'entreprise). Lue et traitée dans la console (/admin/retroaction).
 */

export const STATUTS_RETROACTION: readonly StatutFeedback[] = ["NOUVEAU", "EN_COURS", "RESOLU", "FERME"];
export const LIBELLE_STATUT_RETROACTION: Record<StatutFeedback, string> = { NOUVEAU: "Nouveau", EN_COURS: "En cours", RESOLU: "Résolu", FERME: "Fermé" };
export const TYPES_CAPTURE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const MAX_CAPTURE_OCTETS = 10 * 1024 * 1024;

export class RetroactionRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetroactionRefusee";
  }
}

/** Chemin de la page signalée : relatif au site seulement (jamais une URL externe), 1 000 caractères au plus. */
export function urlSignalee(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  try {
    const u = new URL(s, "https://app.invalid");
    return `${u.pathname}${u.search}`.slice(0, 1000) || "/";
  } catch {
    return "/";
  }
}

export interface NouvelleRetroaction {
  message: unknown;
  url: unknown;
  capture?: { nom: string; type: string; contenu: Buffer } | null;
}

export async function creerRetroaction(orgId: string, user: { id: string; name?: string | null; email?: string | null }, d: NouvelleRetroaction): Promise<string> {
  const message = typeof d.message === "string" ? d.message.trim().slice(0, 4000) : "";
  if (message.length < 3) throw new RetroactionRefusee("Décrivez le problème en quelques mots.");
  let capture: { captureCle: string; captureNom: string; captureType: string } | null = null;
  if (d.capture && d.capture.contenu.length > 0) {
    const ext = TYPES_CAPTURE[d.capture.type];
    if (!ext) throw new RetroactionRefusee("Capture : image PNG, JPEG ou WebP seulement.");
    if (d.capture.contenu.length > MAX_CAPTURE_OCTETS) throw new RetroactionRefusee("Capture trop lourde (10 Mo au plus).");
    const cle = await nouvelleCle(`retroaction/${randomUUID()}.${ext}`, orgId);
    await stockage(orgId).put(cle, d.capture.contenu, d.capture.type);
    capture = { captureCle: cle, captureNom: d.capture.nom.slice(0, 200) || `capture.${ext}`, captureType: d.capture.type };
  }
  const f = await prismaPourOrg(prisma, orgId).feedback.create({
    data: { organizationId: orgId, userId: user.id, userNom: (user.name ?? user.email ?? "—").slice(0, 200), url: urlSignalee(d.url), message, ...capture },
    select: { id: true },
  });
  return f.id;
}

/** Console : rétroactions de toutes les entreprises (lues organisation par organisation : RLS respectée). */
export async function listerRetroactions(filtre: { statut?: StatutFeedback | null; limite?: number } = {}) {
  const orgs = await prisma.organization.findMany({ select: { id: true, nom: true } });
  const nom = new Map(orgs.map((o) => [o.id, o.nom]));
  const lots = await Promise.all(
    orgs.map((o) =>
      prismaPourOrg(prisma, o.id).feedback.findMany({
        where: filtre.statut ? { statut: filtre.statut } : {},
        orderBy: { createdAt: "desc" },
        take: filtre.limite ?? 200,
      }),
    ),
  );
  return lots
    .flat()
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, filtre.limite ?? 200)
    .map((f) => ({ ...f, organisation: nom.get(f.organizationId) ?? f.organizationId }));
}

export async function changerStatutRetroaction(orgId: string, id: string, statut: unknown, par: { id: string }): Promise<StatutFeedback> {
  if (!STATUTS_RETROACTION.includes(statut as StatutFeedback)) throw new RetroactionRefusee("Statut inconnu.");
  const n = await prismaPourOrg(prisma, orgId).feedback.updateMany({ where: { id }, data: { statut: statut as StatutFeedback, traiteParId: par.id } });
  if (n.count !== 1) throw new RetroactionRefusee("Rétroaction introuvable.");
  return statut as StatutFeedback;
}

export async function retroactionDe(orgId: string, id: string) {
  return prismaPourOrg(prisma, orgId).feedback.findUnique({ where: { id } });
}
