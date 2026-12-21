/** Fiches d'essai pour les tests du plan de maison (pas un test : aucun `describe`). */
import type { ElementSaisie, FicheSaisie, Mesure, MurSaisie } from "../types";

export const ok = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
export const nm: Mesure = { mm: null, etat: "NON_MESUREE" };

/** Pièce rectangulaire w × h : m1 en haut (E), m2 à droite (S), m3 en bas (O), m4 à gauche (N). */
export function rectangle(nom: string, w: number, h: number, murs: Partial<Record<"m1" | "m2" | "m3" | "m4", Partial<MurSaisie>>> = {}, elements: ElementSaisie[] = []): FicheSaisie {
  const base: MurSaisie[] = [
    { ref: "m1", direction: "E", longueur: ok(w) },
    { ref: "m2", direction: "S", longueur: ok(h) },
    { ref: "m3", direction: "O", longueur: ok(w) },
    { ref: "m4", direction: "N", longueur: ok(h) },
  ];
  return {
    type: "CHAMBRE",
    nom,
    hauteurPlafond: ok(2438),
    murs: base.map((m) => ({ ...m, ...(murs[m.ref as "m1"] ?? {}) })),
    elements,
  };
}

export function porte(ref: string, murRef: string, position: number, largeur = 810, extra: Partial<ElementSaisie> = {}): ElementSaisie {
  return { ref, type: "PORTE", murRef, position: ok(position), largeur: ok(largeur), profondeur: nm, hauteur: ok(2032), hauteurSol: ok(0), ...extra };
}
