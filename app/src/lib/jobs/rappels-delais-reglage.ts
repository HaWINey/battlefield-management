import { reglagesOrg } from "@/lib/reglages";
import { CLES_RAPPELS, heuresParDefaut, normaliserHeures, type TypeRappel } from "./rappels-delais";

/** Heures des rappels pour ce type, dans l'organisation active. */
export async function lireHeuresRappel(type: TypeRappel): Promise<number[]> {
  const v = await (await reglagesOrg()).lire(CLES_RAPPELS[type]).catch(() => null);
  return v === null ? heuresParDefaut() : normaliserHeures(v);
}

export async function ecrireHeuresRappel(type: TypeRappel, heures: readonly number[]): Promise<number[]> {
  const propres = normaliserHeures(heures);
  await (await reglagesOrg()).ecrire(CLES_RAPPELS[type], propres.join(","));
  return propres;
}
