"use server";

/**
 * L7-05 — Onglet « Semaine » de Rendement : cibles des indicateurs et « La correction de la semaine ». Réglages
 * d'organisation seulement (lib/reglages.ts : `rendement:cibles`, `rendement:correction:AAAA-Www`) ; rien n'est envoyé.
 * Admins seulement (cibles et correction sont les décisions du propriétaire).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { CLE_REGLAGE_CIBLES, LONGUEUR_MAX_CORRECTION, cleReglageCorrection, estCleSemaine, fusionnerCibles, validerCibles } from "@/lib/rendement/semaine";

type Resultat = { ok: boolean; error?: string };

/** Règle une ou plusieurs cibles ({ indicateur: nombre }) ; null = retirer la cible. Les autres cibles sont gardées. */
export const reglerCibles = action({ nom: "rendement.reglerCibles", roles: ["SUPERADMIN", "ADMIN"] }, () => async (_user, cibles: Record<string, unknown>): Promise<Resultat> => {
  const v = validerCibles(cibles);
  if (!v.ok) return { ok: false, error: v.error };
  if (!Object.keys(v.cibles).length) return { ok: false, error: "Aucune cible à régler." };
  const reglages = reglagesDe(await getOrgId());
  await reglages.ecrire(CLE_REGLAGE_CIBLES, fusionnerCibles(await reglages.lire(CLE_REGLAGE_CIBLES), v.cibles));
  revalidatePath("/rendement");
  return { ok: true };
});

/** « La correction de la semaine » : une phrase gardée pour la semaine (clé AAAA-Www) ; texte vide = effacer. */
export const noterCorrection = action({ nom: "rendement.noterCorrection", roles: ["SUPERADMIN", "ADMIN"] }, () => async (_user, semaine: string, texte: string): Promise<Resultat> => {
  const cle = String(semaine ?? "").trim();
  if (!estCleSemaine(cle)) return { ok: false, error: "Semaine invalide (format AAAA-Www, ex. 2026-W50)." };
  const t = String(texte ?? "").replace(/\s+/g, " ").trim();
  if (t.length > LONGUEUR_MAX_CORRECTION) return { ok: false, error: `Une phrase : ${LONGUEUR_MAX_CORRECTION} caractères au plus.` };
  const reglages = reglagesDe(await getOrgId());
  if (t) await reglages.ecrire(cleReglageCorrection(cle), t);
  else await reglages.supprimer(cleReglageCorrection(cle));
  revalidatePath("/rendement");
  return { ok: true };
});
