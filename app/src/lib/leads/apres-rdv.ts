/**
 * Après le rendez-vous, le lead passe tout seul à « Soumission à faire » (L'admin, 2026-12-03).
 *
 * Règle : un lead encore à « RDV booké » dont l'heure du RDV est passée depuis une heure (fin du RDV, durée prise du
 * rendez-vous confirmé s'il est plus long) avance à « Soumission à faire ». Pas si le dernier rendez-vous est noté
 * « client absent » ou annulé. Rien n'est envoyé au client ; une note sur la fiche dit ce qui s'est passé.
 * Lancé par le répartiteur (/api/worker/jobs, toutes les 2 minutes), une organisation à la fois.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { journal } from "@/lib/journal";

const MINUTE = 60_000;
/** Délai minimal après l'heure du RDV avant de passer à « Soumission à faire ». */
export const DELAI_APRES_RDV_MIN = 60;

/** Le RDV est-il terminé ? (code pur) */
export function rdvTermine(rdvAt: Date | null, dernier: { dureeMin: number; statut: string } | null, maintenant = new Date()): boolean {
  if (!rdvAt) return false;
  if (dernier && (dernier.statut === "NO_SHOW" || dernier.statut === "ANNULE")) return false;
  const duree = Math.max(DELAI_APRES_RDV_MIN, dernier?.dureeMin ?? 0);
  return rdvAt.getTime() + duree * MINUTE <= maintenant.getTime();
}

/** Plafond de leads lus par passage (les plus récents d'abord). */
export const MAX_CANDIDATS = 500;

/**
 * Rendez-vous qui décide pour la date de la fiche : celui à la même heure s'il existe, sinon le plus récent (code pur).
 * L2A-08 : avant, toujours le plus récent, même un rendez-vous annulé à une autre date.
 */
export function rdvDeLaFiche<A extends { dateHeure: Date }>(rdvAt: Date | null, appointments: A[]): A | null {
  if (!appointments.length) return null;
  return (rdvAt && appointments.find((a) => a.dateHeure.getTime() === rdvAt.getTime())) || appointments[0];
}

/** Passe à « Soumission à faire » les leads dont le RDV est terminé. Retourne le nombre de leads avancés. */
export async function avancerApresRdv(maintenant = new Date()): Promise<number> {
  const { db } = await prismaOrg();
  // L2A-08 : avant, 50 candidats SANS tri : les leads restés à « RDV booké » après un « client absent » occupaient les
  // 50 places pour toujours et les vrais RDV terminés n'étaient plus traités. Tri du plus récent et plafond plus large.
  // Depuis L2A-19, « client absent » retire la date de la fiche (le lead sort des candidats) ; les anciens restent
  // candidats sans rien bloquer. La règle elle-même (décision n° 2 du PLAN) n'est pas changée.
  const candidats = await db.lead.findMany({
    where: { stage: "RDV_BOOKE", archivedAt: null, rdvAt: { lte: new Date(maintenant.getTime() - DELAI_APRES_RDV_MIN * MINUTE) } },
    select: { id: true, title: true, rdvAt: true, appointments: { orderBy: { dateHeure: "desc" }, take: 5, select: { dureeMin: true, statut: true, dateHeure: true } } },
    orderBy: { rdvAt: "desc" },
    take: MAX_CANDIDATS,
  });
  let n = 0;
  for (const l of candidats) {
    if (!rdvTermine(l.rdvAt, rdvDeLaFiche(l.rdvAt, l.appointments), maintenant)) continue;
    try {
      // Condition sur l'étape dans l'écriture : un déplacement fait entre-temps n'est jamais écrasé.
      const r = await db.lead.updateMany({ where: { id: l.id, stage: "RDV_BOOKE" }, data: { stage: "SOUMISSION_A_FAIRE" } });
      if (!r.count) continue;
      n++;
      await db.activity.create({ data: { organizationId: await getOrgId(), type: "NOTE", leadId: l.id, contenu: "RDV passé : le lead est passé tout seul à « Soumission à faire »." } }).catch(() => undefined);
      await recordAudit({
        entityType: "LEAD", entityId: l.id, action: "UPDATE", user: { id: null as unknown as string, name: "système" },
        summary: "Étape : RDV booké → Soumission à faire (RDV passé)",
        changes: { stage: { from: "RDV booké", to: "Soumission à faire" } },
      });
    } catch (e) {
      journal.warn("[apres-rdv] lead non avancé", l.id, (e as Error).message);
    }
  }
  return n;
}
