/**
 * Pause de la prospection protégée par le code (L2A-41, lot 2a).
 *
 * L'admin a arrêté les NOUVEAUX contacts : partenaires le 2026-11-20, sous-traitants (campagne de demande de prix) le
 * 2026-11-16. Réglages d'organisation `prospection:partenaires` et `prospection:sous_traitants` : seule la valeur
 * « active » permet d'importer / chercher / lancer de nouveaux contacts ; ABSENT = EN PAUSE (défaut prudent).
 * Les relances et les réponses aux contacts déjà joints ne passent pas par ici : elles continuent.
 */

export type DomaineProspection = "partenaires" | "sous_traitants";

export const DOMAINES_PROSPECTION: readonly DomaineProspection[] = ["partenaires", "sous_traitants"];

export const cleProspection = (d: DomaineProspection): string => `prospection:${d}`;

export const VALEUR_ACTIVE = "active";
export const VALEUR_PAUSE = "pause";

/** Valeur du réglage → en pause ? Tout sauf « active » (absent, vide, illisible) = pause. */
export function prospectionEnPauseDepuis(brut: string | null | undefined): boolean {
  return (brut ?? "").trim().toLowerCase() !== VALEUR_ACTIVE;
}

export const MESSAGE_PAUSE: Record<DomaineProspection, string> = {
  partenaires:
    "Prospection en pause : aucun nouveau partenaire n'est importé, cherché ni contacté (interrupteur du bandeau en haut de /referencement ou /sous-traitants, administrateur ; MCP prospection.regler). Les relances et réponses des partenaires déjà joints continuent.",
  sous_traitants:
    "Prospection en pause : aucune nouvelle demande de prix n'est lancée aux sous-traitants (interrupteur du bandeau en haut de /referencement ou /sous-traitants, administrateur ; MCP prospection.regler). Les relances et réponses des sous-traitants déjà joints continuent.",
};

/** Lit le réglage de l'organisation active. Erreur de lecture = pause (jamais de prospection par accident). */
export async function prospectionEnPause(d: DomaineProspection): Promise<boolean> {
  try {
    const { reglagesOrg } = await import("@/lib/reglages");
    return prospectionEnPauseDepuis(await (await reglagesOrg()).lire(cleProspection(d)));
  } catch {
    return true;
  }
}

/** État des deux domaines (bandeaux, MCP). */
export async function etatProspection(): Promise<Record<DomaineProspection, "pause" | "active">> {
  const [p, s] = await Promise.all(DOMAINES_PROSPECTION.map((d) => prospectionEnPause(d)));
  return { partenaires: p ? "pause" : "active", sous_traitants: s ? "pause" : "active" };
}
