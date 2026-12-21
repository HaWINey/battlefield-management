"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.2) — actions de la motivation : objectifs (ObjectifPap) et compétitions
 * (CompetitionPap), ADMIN seulement. Préfixe pap.motivation. (fonction porte_a_porte, lib/acces/fonctions.ts « pap »).
 * Commissions : les actions de D (server/pap/gestion.ts : pap.commissions.approuver / payer / forcer) sont réutilisées.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { validerCompetition, validerObjectif, type EntreeCompetition, type EntreeObjectif } from "@/lib/pap/motivation";
import { enregistrerCompetition, enregistrerObjectif, supprimerCompetition, supprimerObjectif } from "@/lib/pap/motivation-donnees";

const CHEMIN = "/porte-a-porte/classements";

/** Crée (id null) ou modifie un objectif → { ok, id }. vendeurId null = objectif de l'équipe. */
export const enregistrerObjectifAction = action({ nom: "pap.motivation.enregistrerObjectif", roles: ["ADMIN"] }, () => async (user, id: string | null, e: EntreeObjectif & { actif?: boolean }) => {
  const invalide = validerObjectif(e ?? {});
  if (invalide) return { ok: false, error: invalide };
  const r = await enregistrerObjectif(await getOrgId(), id, { vendeurId: e.vendeurId ?? null, mesure: e.mesure, periode: e.periode, cible: e.cible, ...(typeof e.actif === "boolean" ? { actif: e.actif } : {}) });
  if (!r.ok) return r;
  await recordAudit({ entityType: "ORGANISATION", entityId: r.id, action: id ? "UPDATE" : "CREATE", user, summary: `Porte-à-porte : objectif ${e.cible} ${e.mesure} / ${e.periode}${e.vendeurId ? "" : " (équipe)"}` });
  revalidatePath(CHEMIN);
  return { ok: true, id: r.id };
});

export const supprimerObjectifAction = action({ nom: "pap.motivation.supprimerObjectif", roles: ["ADMIN"] }, () => async (user, id: string) => {
  if (!(await supprimerObjectif(await getOrgId(), id))) return { ok: false, error: "Objectif introuvable." };
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "DELETE", user, summary: "Porte-à-porte : objectif supprimé" });
  revalidatePath(CHEMIN);
  return { ok: true };
});

/** Crée (id null) ou modifie une compétition (dates AAAA-MM-JJ, fin incluse) → { ok, id }. */
export const enregistrerCompetitionAction = action({ nom: "pap.motivation.enregistrerCompetition", roles: ["ADMIN"] }, () => async (user, id: string | null, e: EntreeCompetition & { actif?: boolean }) => {
  const invalide = validerCompetition(e ?? {});
  if (invalide) return { ok: false, error: invalide };
  const r = await enregistrerCompetition(await getOrgId(), id, { nom: e.nom, mesure: e.mesure, debut: e.debut, fin: e.fin, prix: e.prix ?? null, ...(typeof e.actif === "boolean" ? { actif: e.actif } : {}) });
  if (!r.ok) return r;
  await recordAudit({ entityType: "ORGANISATION", entityId: r.id, action: id ? "UPDATE" : "CREATE", user, summary: `Porte-à-porte : compétition « ${e.nom} » (${e.debut} au ${e.fin})` });
  revalidatePath(CHEMIN);
  return { ok: true, id: r.id };
});

export const supprimerCompetitionAction = action({ nom: "pap.motivation.supprimerCompetition", roles: ["ADMIN"] }, () => async (user, id: string) => {
  if (!(await supprimerCompetition(await getOrgId(), id))) return { ok: false, error: "Compétition introuvable." };
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "DELETE", user, summary: "Porte-à-porte : compétition supprimée" });
  revalidatePath(CHEMIN);
  return { ok: true };
});
