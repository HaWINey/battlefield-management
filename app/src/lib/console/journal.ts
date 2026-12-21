import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";

/**
 * Journal IMMUABLE de la plateforme (module 13 R5) : table PlatformAccessLog (trigger : ni UPDATE, ni DELETE, ni TRUNCATE).
 * Table de la PLATEFORME (aucune colonne organizationId → hors RLS par organisation) : lue par la console seulement.
 */

export type ActionPlateforme =
  | "CONSULTATION"
  | "RECHERCHE"
  | "TELECHARGEMENT"
  | "EXPORT"
  | "MODIFICATION"
  | "CONFORMITE_OUVERTURE"
  | "CONFORMITE_REFUS"
  | "CONFORMITE_FIN"
  | "SUPPORT_DEBUT"
  | "SUPPORT_FIN"
  | "SUPPORT_ACTION"
  | "SUPPORT_ACTION_REFUSEE"
  // Cycle de vie (module 13 R15/R17)
  | "SUSPENSION"
  | "REACTIVATION"
  | "FERMETURE"
  | "SUPPRESSION_DEMANDEE"
  | "SUPPRESSION";

export interface EntreeJournalPlateforme {
  admin: { id: string; name?: string | null; email?: string | null };
  orgCibleId?: string | null;
  ressource: string;
  ressourceId?: string | null;
  action: ActionPlateforme;
  motif?: string | null;
  details?: string | null;
  ip?: string | null;
}

/** IP du client (CF-Connecting-IP, non falsifiable derrière le tunnel) ; null hors requête. */
export async function ipRequete(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    return headers().get("cf-connecting-ip")?.trim() || null;
  } catch {
    return null;
  }
}

/** Ajoute une ligne. Lève en cas d'échec : une consultation non journalisée ne doit pas être servie. */
export async function journaliserPlateforme(e: EntreeJournalPlateforme): Promise<string> {
  const ip = e.ip !== undefined ? e.ip : await ipRequete();
  const l = await prisma.platformAccessLog.create({
    data: {
      adminUserId: e.admin.id,
      adminNom: (e.admin.name ?? e.admin.email ?? "—").slice(0, 200),
      orgCibleId: e.orgCibleId ?? null,
      ressource: e.ressource.slice(0, 100),
      ressourceId: e.ressourceId?.slice(0, 200) ?? null,
      action: e.action,
      motif: e.motif?.slice(0, 500) ?? null,
      details: e.details?.slice(0, 1000) ?? null,
      ip,
    },
    select: { id: true },
  });
  return l.id;
}

/** Version « au mieux » (journal secondaire : ne bloque jamais l'appelant). */
export async function journaliserPlateformeAuMieux(e: EntreeJournalPlateforme): Promise<void> {
  await journaliserPlateforme(e).catch((err) => journal.error("[console] journal de la plateforme impossible", err));
}

export async function lireJournalPlateforme(filtre: { orgCibleId?: string; action?: string; limite?: number } = {}) {
  return prisma.platformAccessLog.findMany({
    where: { ...(filtre.orgCibleId ? { orgCibleId: filtre.orgCibleId } : {}), ...(filtre.action ? { action: filtre.action } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(filtre.limite ?? 200, 1000),
  });
}
