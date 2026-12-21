/**
 * Étapes « Travaux inclus » d'une option (imprimées dans le PDF / DOCX) — code PUR.
 * Étapes écrites à la main (EstimateOption.etapesClientPerso) prioritaires ; sinon fusion des étapes des recettes,
 * dans l'ordre des lignes, sans doublon (comparaison en minuscules, sans accents, espaces réduits).
 */

export const MAX_ETAPES = 40;
export const MAX_LONGUEUR_ETAPE = 300;

export const cleEtape = (e: string): string =>
  e.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s.;:,!]+$/g, "").replace(/\s+/g, " ").trim();

/** Fusionne des listes d'étapes (une par ligne) : ordre conservé, doublons normalisés retirés, vides ignorés. */
export function fusionnerEtapes(listes: readonly (readonly string[])[]): string[] {
  const vues = new Set<string>();
  const out: string[] = [];
  for (const l of listes) for (const brut of l) {
    const e = brut.trim();
    const k = cleEtape(e);
    if (!k || vues.has(k)) continue;
    vues.add(k);
    out.push(e);
  }
  return out;
}

/** Étapes perso valides (string[] non vide, nettoyé) ou null (= auto). */
export function etapesPersoValides(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const l = v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, MAX_LONGUEUR_ETAPE)).filter(Boolean).slice(0, MAX_ETAPES);
  return l.length ? l : null;
}

/** Étapes imprimées : perso si remplies, sinon les étapes des recettes fusionnées. */
export function etapesOption(perso: unknown, auto: readonly string[]): string[] {
  return etapesPersoValides(perso) ?? fusionnerEtapes([auto]);
}
