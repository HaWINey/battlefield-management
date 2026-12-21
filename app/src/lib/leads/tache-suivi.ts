/**
 * Une seule tâche de suivi ouverte par lead (phase 3 de la refonte des relances, l'admin 2026-12-05).
 * Toutes les tâches automatiques d'un lead (réponse à traiter, recontacter, appeler, reprise humaine, demande par
 * courriel…) passent par `creerTacheSuiviLead` :
 *  - même titre qu'une tâche ouverte → pas de doublon : l'ouverte est mise à jour (échéance la plus proche, priorité
 *    la plus haute, nouvelle description) ;
 *  - autre titre → la nouvelle tâche REMPLACE les tâches de suivi ouvertes du lead (fermées ; leurs titres sont
 *    recopiés dans la description, rien ne se perd).
 * Les tâches écrites à la main (page Tâches, MCP) ne sont jamais fermées : leur titre ne commence pas par un pictogramme.
 */
import type { Prisma, TodoPriority } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";

/** Origine posée sur les tâches créées ici (titre sans pictogramme compris). */
export const ORIGINE_SUIVI = "SUIVI";

/** Tâche « de suivi » : titre commençant par un pictogramme des tâches automatiques, ou tâche d'appel de signature. */
const RE_SUIVI = /^(📲|📞|✍️|⚠️|✉️|📅|🔄|🤖|✅|🖼️|🚪)/u;

export function estTacheSuivi(t: { titre: string; origine?: string | null }): boolean {
  return t.origine === "SIGNATURE" || t.origine === ORIGINE_SUIVI || RE_SUIVI.test(t.titre.trim());
}

const RANG: Record<TodoPriority, number> = { BASSE: 0, NORMALE: 1, HAUTE: 2 };

function plusProche(a: Date | null | undefined, b: Date | null | undefined): Date | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a < b ? a : b;
}

const fmt = (d: Date | null) => (d ? ` (échéance ${d.toISOString().slice(0, 10)})` : "");

export type DonneesTacheSuivi = Prisma.TodoUncheckedCreateInput & { leadId: string };

/** Crée (ou fusionne) la tâche de suivi d'un lead. Rend l'id de la tâche ouverte qui reste. */
export async function creerTacheSuiviLead(data: DonneesTacheSuivi): Promise<{ id: string; fusion: "doublon" | "remplace" | null }> {
  const { db } = await prismaOrg();
  const ouvertes = (
    await db.todo.findMany({
      where: { leadId: data.leadId, projectId: null, statut: { not: "FAIT" } },
      select: { id: true, titre: true, origine: true, echeance: true, priorite: true },
      orderBy: { createdAt: "asc" },
    })
  ).filter(estTacheSuivi);

  const meme = ouvertes.find((t) => t.titre.trim() === String(data.titre).trim());
  if (meme) {
    const priorite = data.priorite && RANG[data.priorite] > RANG[meme.priorite] ? data.priorite : meme.priorite;
    await db.todo.update({
      where: { id: meme.id },
      data: { echeance: plusProche(meme.echeance, data.echeance ? new Date(data.echeance) : null), priorite, ...(data.description ? { description: data.description } : {}) },
    });
    // Les autres tâches de suivi ouvertes (doublons d'avant) sont fermées.
    const autres = ouvertes.filter((t) => t.id !== meme.id).map((t) => t.id);
    if (autres.length) await db.todo.updateMany({ where: { id: { in: autres } }, data: { statut: "FAIT" } });
    return { id: meme.id, fusion: "doublon" };
  }

  const remplace = ouvertes.map((t) => `« ${t.titre} »${fmt(t.echeance)}`);
  const description = [data.description ?? "", remplace.length ? `Remplace : ${remplace.join(" ; ")}` : ""].filter(Boolean).join("\n\n");
  const cree = await db.todo.create({ data: { ...data, origine: data.origine ?? ORIGINE_SUIVI, description: description || null }, select: { id: true } });
  if (ouvertes.length) await db.todo.updateMany({ where: { id: { in: ouvertes.map((t) => t.id) } }, data: { statut: "FAIT" } });
  return { id: cree.id, fusion: ouvertes.length ? "remplace" : null };
}
