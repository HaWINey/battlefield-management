/**
 * Pièces du test d'acceptation (2026-10-07) — exemples réels décrits par l'admin.
 * Utilisées par les tests et pour vérifier le rendu du plan.
 */
import type { ElementSaisie, FicheSaisie, Mesure, MurSaisie } from "./types";
import { NON_MESUREE } from "./types";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const E = (mm: number): Mesure => ({ mm, etat: "ESTIMEE" });
const NM = NON_MESUREE;

const mur = (ref: string, direction: MurSaisie["direction"], longueur: Mesure, nom?: string, note?: string): MurSaisie =>
  ({ ref, direction, longueur, nom: nom ?? null, note: note ?? null });

const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  nom: null, murRef: null, position: NM, coin: null, relation: null, referenceRef: null,
  largeur: NM, profondeur: NM, hauteur: NM, hauteurSol: NM, note: null, ...p,
});

/** TEST D'ACCEPTATION — la cuisine, telle que décrite (mesures en mm). */
export const CUISINE: FicheSaisie = {
  type: "CUISINE",
  nom: "Cuisine",
  hauteurPlafond: NM,
  murs: [
    mur("m1", "E", C(1360), "Alcôve — fond"),
    mur("m2", "S", C(980), "Alcôve — retour"),
    mur("m3", "E", C(1850), "Mur du fond"),
    mur("m4", "S", E(2990), "Mur de droite", "Déduit : 3970 − 980"),
    mur("m5", "O", C(3210), "Côté salle à manger", "222 cm de mur + 99 cm d'ouverture"),
    mur("m6", "N", C(3970), "Mur de la fenêtre", "Mesuré depuis le fond : 98 + 113 + 186"),
  ],
  elements: [
    el({ ref: "e1", type: "FENETRE", murRef: "m6", position: C(1860), largeur: C(1130) }),
    el({ ref: "e2", type: "EVIER", murRef: "m6", relation: "CENTRE_SUR", referenceRef: "e1" }),
    el({ ref: "e3", type: "LAVE_VAISSELLE", murRef: "m6", relation: "A_GAUCHE_DE", referenceRef: "e2" }),
    el({ ref: "e4", type: "CUISINIERE", murRef: "m6", relation: "A_GAUCHE_DE", referenceRef: "e3" }),
    el({ ref: "e5", type: "HOTTE", murRef: "m6", relation: "CENTRE_SUR", referenceRef: "e4" }),
    el({ ref: "e6", type: "RADIATEUR", murRef: "m6", coin: "DEBUT", largeur: E(600), note: "≈ 60 cm, non confirmé — à prendre sur place" }),
    el({ ref: "e7", type: "GARDE_MANGER", murRef: "m3", coin: "FIN", largeur: C(970) }),
    // « En haut à droite » dans les notes de l'admin (salle à manger en haut = ce plan tourné de 180°)
    // = coin SUD-OUEST ici : fin de m5 (parcouru vers l'ouest), après les 222 cm de mur.
    el({ ref: "e8", type: "OUVERTURE", nom: "Vers la salle à manger", murRef: "m5", coin: "FIN", largeur: C(990) }),
    el({ ref: "e9", type: "PORTE", nom: "Porte extérieure (alcôve)", murRef: null, note: "Mur à relever sur place" }),
    el({ ref: "e10", type: "PORTE", nom: "Porte du sous-sol (alcôve)", murRef: null, note: "Mur à relever sur place" }),
  ],
};

/** TEST D'ACCEPTATION — la salle de bain, aucune mesure prise. */
export const SALLE_DE_BAIN: FicheSaisie = {
  type: "SALLE_DE_BAIN",
  nom: "Salle de bain",
  hauteurPlafond: NM,
  notes: "Pièce étroite et longue ; le fond (fenêtre) est un côté court.",
  murs: [
    mur("m1", "E", NM, "Mur du fond (fenêtre)"),
    mur("m2", "S", NM, "Mur de droite"),
    mur("m3", "O", NM, "Mur de l'entrée"),
    mur("m4", "N", NM, "Mur de gauche"),
  ],
  elements: [
    el({ ref: "e1", type: "FENETRE", murRef: "m1" }),
    el({ ref: "e2", type: "BAIN", murRef: "m1", relation: "CENTRE_SUR", referenceRef: "e1", largeur: E(1524), note: "60 po nominal" }),
    el({ ref: "e3", type: "VANITE", murRef: "m4" }),
    el({ ref: "e4", type: "TOILETTE", murRef: "m2" }),
    el({ ref: "e5", type: "LINGERIE", murRef: "m2", note: "« presque sur toute la largeur » — mur à confirmer" }),
  ],
};

