/**
 * Garantie imprimée dans une soumission (PDF, DOCX, courriel) — code PUR.
 * Remplace le booléen `garantie2ans` (gardé en rétrocompatibilité : true = 24 mois).
 */

export interface GarantieSoumission {
  active: boolean;
  /** Durée en mois (12 = 1 an, 24 = 2 ans, 18 = 18 mois). */
  dureeMois: number;
  /** Texte libre : remplace la phrase générée dans la section « Garantie ». */
  texte?: string | null;
  /** Mention courte de l'encadré quand les durées diffèrent selon les travaux (plan 22, lib/contrat/garantie.ts). */
  mention?: string | null;
}

export const MOIS_GARANTIE_MAX = 240;

/** « 1 an », « 2 ans », « 18 mois ». */
export function libelleDureeGarantie(mois: number): string {
  if (mois % 12 === 0) {
    const ans = mois / 12;
    return `${ans} an${ans > 1 ? "s" : ""}`;
  }
  return `${mois} mois`;
}

/** Garantie valide (durée entière 1 à 240 mois) ou null. */
export function garantieValide(g: unknown): GarantieSoumission | null {
  if (!g || typeof g !== "object") return null;
  const o = g as Record<string, unknown>;
  if (typeof o.active !== "boolean") return null;
  const mois = Number(o.dureeMois);
  if (o.active && (!Number.isInteger(mois) || mois < 1 || mois > MOIS_GARANTIE_MAX)) return null;
  const texte = typeof o.texte === "string" && o.texte.trim() ? o.texte.trim().slice(0, 600) : null;
  const mention = o.active && typeof o.mention === "string" && o.mention.trim() ? o.mention.trim().slice(0, 160) : null;
  return { active: o.active, dureeMois: o.active ? mois : Number.isInteger(mois) && mois > 0 ? mois : 24, texte, ...(mention ? { mention } : {}) };
}

/** Garantie retenue d'un brouillon : `garantie` si présente, sinon `garantie2ans` (true = 24 mois). */
export function garantieDuBrouillon(d: { garantie?: GarantieSoumission | null; garantie2ans?: boolean }): GarantieSoumission | null {
  const g = garantieValide(d.garantie);
  if (g) return g.active ? g : null;
  return d.garantie2ans ? { active: true, dureeMois: 24, texte: null } : null;
}

/** Mention courte de l'encadré : « Garantie de 2 ans sur la main-d'œuvre ». */
export function mentionGarantie(g: GarantieSoumission | null): string | null {
  if (!g?.active) return null;
  return g.mention || `Garantie de ${libelleDureeGarantie(g.dureeMois)} sur la main-d'œuvre`;
}

/** Phrase de la section « Garantie » : texte libre, sinon phrase générée (2 ans = phrase d'origine, inchangée). */
export function phraseGarantie(g: GarantieSoumission | null): string | null {
  if (!g?.active) return null;
  if (g.texte) return g.texte;
  return `Les travaux décrits sont couverts par une garantie de ${libelleDureeGarantie(g.dureeMois)} sur la main-d'œuvre (défauts d'installation), à compter de la fin des travaux.`;
}

/**
 * Ce qu'on retient avant de générer : choix explicite > ancien booléen > défaut de l'entreprise > habitude du gabarit.
 * Renvoie la garantie à poser sur le brouillon (null = ne rien changer).
 */
export function garantieChoisie(p: {
  garantie?: GarantieSoumission | null;
  garantie2ans?: boolean | null;
  defautMois?: number | null;
  defautTexte?: string | null;
}): GarantieSoumission | null {
  const g = garantieValide(p.garantie);
  if (g) return g;
  if (typeof p.garantie2ans === "boolean") return { active: p.garantie2ans, dureeMois: 24, texte: null };
  if (typeof p.defautMois === "number") return p.defautMois > 0 ? { active: true, dureeMois: p.defautMois, texte: p.defautTexte?.trim() || null } : { active: false, dureeMois: 24, texte: null };
  return null;
}
