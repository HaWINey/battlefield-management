/**
 * Équipement standard d'un véhicule (module Camions et santé-sécurité, étape a) : liste du gabarit de l'organisation
 * (`reglages.gabaritEquipement`) fusionnée avec l'état stocké dans `Vehicle.equipement`. Code PUR (aucune base).
 */
import type { ElementGabarit } from "./reglages";

export const ETATS_EQUIPEMENT = ["PRESENT", "MANQUANT", "A_REMPLACER"] as const;
export type EtatEquipement = (typeof ETATS_EQUIPEMENT)[number];
export const LIBELLE_ETAT: Record<EtatEquipement, string> = { PRESENT: "Présent", MANQUANT: "Manquant", A_REMPLACER: "À remplacer" };

export interface ElementEquipement {
  cle: string;
  libelle: string;
  /** null = jamais vérifié. */
  etat: EtatEquipement | null;
  note: string | null;
}

export const estEtat = (v: unknown): v is EtatEquipement => typeof v === "string" && (ETATS_EQUIPEMENT as readonly string[]).includes(v);

/** Lit le JSON stocké (tolérant : entrées invalides ignorées). */
export function lireEquipementStocke(brut: unknown): ElementEquipement[] {
  if (!Array.isArray(brut)) return [];
  const res: ElementEquipement[] = [];
  for (const x of brut) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (typeof o.cle !== "string" || !o.cle) continue;
    res.push({
      cle: o.cle,
      libelle: typeof o.libelle === "string" && o.libelle ? o.libelle : o.cle,
      etat: estEtat(o.etat) ? o.etat : null,
      note: typeof o.note === "string" && o.note.trim() ? o.note.trim() : null,
    });
  }
  return res;
}

/** Gabarit d'abord (dans son ordre), puis les éléments propres au véhicule absents du gabarit. */
export function equipementDuVehicule(brut: unknown, gabarit: ElementGabarit[]): ElementEquipement[] {
  const stocke = lireEquipementStocke(brut);
  const parCle = new Map(stocke.map((e) => [e.cle, e]));
  const res: ElementEquipement[] = gabarit.map((g) => {
    const s = parCle.get(g.cle);
    return { cle: g.cle, libelle: g.libelle, etat: s?.etat ?? null, note: s?.note ?? null };
  });
  const duGabarit = new Set(gabarit.map((g) => g.cle));
  for (const s of stocke) if (!duGabarit.has(s.cle)) res.push(s);
  return res;
}

/** Nombre d'éléments manquants ou à remplacer. */
export const problemesEquipement = (liste: ElementEquipement[]) => liste.filter((e) => e.etat === "MANQUANT" || e.etat === "A_REMPLACER").length;
