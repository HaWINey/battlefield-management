/**
 * Cible dite à la voix → clé de cible du croquis (mêmes clés que tableau-blanc.tsx : ref du mur, « plafond »,
 * « plafondbas », « sol:ecart », « diag:<ref> », « hmur:<ref> », « epmur:<ref> »). Module PUR.
 */
import type { FicheSaisie } from "@/lib/fiches/types";
import type { CibleVoix } from "./commandes";

export const CIBLE_PLANCHER_VOIX = "sol:ecart";

/** Clé de la cible, ou null si elle n'existe pas dans cette fiche (mur 7 d'une pièce de 4 murs, pas de diagonale…). */
export function cleCibleVoix(fiche: Pick<FicheSaisie, "murs" | "controles" | "plafond">, c: CibleVoix): string | null {
  const mur = (n: number) => fiche.murs[n - 1]?.ref ?? null;
  switch (c.genre) {
    case "mur": return mur(c.numero);
    case "hauteurMur": { const r = mur(c.numero); return r ? `hmur:${r}` : null; }
    case "epaisseurMur": { const r = mur(c.numero); return r ? `epmur:${r}` : null; }
    case "plafond": return "plafond";
    case "plafondBas": return fiche.plafond && fiche.plafond.forme !== "PLAT" ? "plafondbas" : null;
    case "plancher": return CIBLE_PLANCHER_VOIX;
    case "diagonale": {
      const l = fiche.controles ?? [];
      const d = c.numero === null ? l.find((x) => x.longueur.mm === null) ?? l[0] : l[c.numero - 1];
      return d ? `diag:${d.ref}` : null;
    }
  }
}

/** Ref du mur d'une commande « élément » : numéro dit, sinon le mur visé en ce moment (clé de cible d'un mur), sinon null. */
export function murDeCommande(fiche: Pick<FicheSaisie, "murs">, murNumero: number | null, cibleCourante: string | null): string | null {
  if (murNumero !== null) return fiche.murs[murNumero - 1]?.ref ?? null;
  if (!cibleCourante) return null;
  const ref = cibleCourante.includes(":") ? cibleCourante.split(":")[1] : cibleCourante;
  return fiche.murs.some((m) => m.ref === ref) ? ref : null;
}
