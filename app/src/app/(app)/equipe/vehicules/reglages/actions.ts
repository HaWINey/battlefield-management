"use server";

/**
 * Réglages de la vérification hebdomadaire des camions (étape b, 2026-12-11) : gabarit des points et jour / heure du
 * rappel au conducteur habituel. ADMIN / SUPERADMIN. Contrôle MCP : lib/mcp/pont/modules/flotte_inspection.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { ecrireReglagesFlotte, lireReglagesFlotte, type PointInspection } from "@/lib/flotte/reglages";

export interface EntreeReglagesInspection {
  /** Absent = inchangé. Chaque point : libellé (obligatoire), clé (stable ; tirée du libellé si absente), mensuel. */
  gabaritInspection?: { cle?: string | null; libelle: string; mensuel?: boolean | null }[];
  /** Absent = inchangé. jour : 1 = lundi … 7 = dimanche ; heure : 0-23, heure de Québec. */
  rappelInspection?: { jour: number; heure: number };
}

const versCle = (libelle: string) =>
  libelle.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export const enregistrerReglagesInspection = action({ nom: "flotte.reglages.inspection", roles: ["ADMIN"] }, () => async (user, entree: EntreeReglagesInspection) => {
  const orgId = await getOrgId();
  const partiel: { gabaritInspection?: PointInspection[]; rappelInspection?: { jour: number; heure: number } } = {};

  if (entree?.gabaritInspection !== undefined) {
    if (!Array.isArray(entree.gabaritInspection)) return { ok: false, error: "Gabarit invalide." };
    const vus = new Set<string>();
    const points: PointInspection[] = [];
    for (const p of entree.gabaritInspection) {
      const libelle = String(p?.libelle ?? "").trim().slice(0, 120);
      if (!libelle) continue;
      let cle = versCle(String(p?.cle ?? "").trim() || libelle) || `point_${points.length + 1}`;
      while (vus.has(cle)) cle = `${cle}_2`;
      vus.add(cle);
      points.push({ cle, libelle, ...(p?.mensuel ? { mensuel: true } : {}) });
    }
    if (!points.length) return { ok: false, error: "Il faut au moins un point à vérifier." };
    if (points.length > 40) return { ok: false, error: "40 points au plus." };
    partiel.gabaritInspection = points;
  }

  if (entree?.rappelInspection !== undefined) {
    const jour = Math.round(Number(entree.rappelInspection?.jour));
    const heure = Math.round(Number(entree.rappelInspection?.heure));
    if (!(jour >= 1 && jour <= 7)) return { ok: false, error: "Jour du rappel invalide (1 = lundi … 7 = dimanche)." };
    if (!(heure >= 0 && heure <= 23)) return { ok: false, error: "Heure du rappel invalide (0 à 23)." };
    partiel.rappelInspection = { jour, heure };
  }

  if (!partiel.gabaritInspection && !partiel.rappelInspection) return { ok: false, error: "Rien à modifier." };
  const avant = await lireReglagesFlotte(orgId);
  await ecrireReglagesFlotte(orgId, partiel);
  await recordAudit({
    entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user,
    summary: [
      partiel.gabaritInspection ? `Points de la vérification hebdomadaire : ${partiel.gabaritInspection.length} (avant ${avant.gabaritInspection.length})` : null,
      partiel.rappelInspection ? `Rappel : jour ${partiel.rappelInspection.jour} à ${partiel.rappelInspection.heure} h (avant jour ${avant.rappelInspection.jour} à ${avant.rappelInspection.heure} h)` : null,
    ].filter(Boolean).join(" ; "),
  });
  revalidatePath("/equipe/vehicules/reglages");
  return { ok: true };
});
