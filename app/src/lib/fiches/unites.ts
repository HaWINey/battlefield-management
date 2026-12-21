/**
 * Unités des fiches de mesures. La base ne contient QUE des millimètres
 * entiers : la conversion depuis cm / po a lieu une seule fois, à la saisie.
 */

export type UniteAffichage = "cm" | "po";

/** Mémoire de l'unité, PAR NAVIGATEUR (localStorage), partagée par la Pièce et ses variantes. */
export const CLE_UNITE_MEMORISEE = "fiches:unite";

/** Valeur mémorisée → unité ; rien ou valeur invalide → centimètres (comme avant). */
export function uniteDepuisMemoire(valeur: string | null | undefined): UniteAffichage {
  return valeur === "po" ? "po" : "cm";
}

const MM_PAR_PO = 25.4;

/**
 * Saisie → mm entier, ou null si vide / illisible.
 *   cm : « 98 », « 97,5 », « 97.5 »
 *   po : « 60 », « 38 1/2 », « 38-1/2 », « 3/4 », « 38,5 »
 * 60 po = 1524 mm exactement.
 */
export function saisieEnMm(brute: string, unite: UniteAffichage): number | null {
  const t = brute.trim().replace(",", ".");
  if (!t) return null;
  let valeur: number | null = null;
  if (unite === "cm") {
    valeur = /^\d+(\.\d+)?$/.test(t) ? Number(t) * 10 : null;
  } else {
    const m = /^(?:(\d+(?:\.\d+)?)(?:[\s-]+(\d+)\/(\d+))?|(\d+)\/(\d+))$/.exec(t);
    if (m) {
      if (m[4]) valeur = (Number(m[4]) / Number(m[5])) * MM_PAR_PO;
      else valeur = (Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0)) * MM_PAR_PO;
    }
  }
  if (valeur === null || !isFinite(valeur) || valeur < 0) return null;
  return Math.round(valeur);
}

/** mm → texte d'affichage : « 321 cm », « 97,5 cm » ou « 126 3/8 po » (au 1/8 po). */
export function mmEnTexte(mm: number, unite: UniteAffichage): string {
  if (unite === "cm") {
    const cm = Math.round(mm) / 10;
    return `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 }).format(cm)} cm`;
  }
  const huitiemes = Math.round((mm / MM_PAR_PO) * 8);
  const entier = Math.floor(huitiemes / 8);
  let reste = huitiemes % 8;
  if (reste === 0) return `${entier} po`;
  let den = 8;
  while (reste % 2 === 0) { reste /= 2; den /= 2; }
  return entier > 0 ? `${entier} ${reste}/${den} po` : `${reste}/${den} po`;
}

/** mm → valeur éditable dans un champ (sans l'unité). */
export function mmEnSaisie(mm: number | null, unite: UniteAffichage): string {
  if (mm === null) return "";
  return mmEnTexte(mm, unite).replace(/ (cm|po)$/, "");
}
