import { reglagesOrg } from "@/lib/reglages";
import { CLE_OBJECTIF_IA, OBJECTIF_DEFAUT, objectifValide, type ObjectifIa } from "./objectif";

/** Objectif de l'IA de l'organisation active (défaut : visite). */
export async function lireObjectifIa(): Promise<ObjectifIa> {
  const v = await (await reglagesOrg()).lire(CLE_OBJECTIF_IA).catch(() => null);
  return objectifValide(v) ?? OBJECTIF_DEFAUT;
}

export async function ecrireObjectifIa(objectif: ObjectifIa): Promise<void> {
  await (await reglagesOrg()).ecrire(CLE_OBJECTIF_IA, objectif);
}
