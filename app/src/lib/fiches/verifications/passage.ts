/**
 * « Est-ce que ça rentre ? » (plan mesures-reekon § 7, lot F) — PUR.
 *
 * Un objet rigide (boîte largeur × profondeur × hauteur : frigo, bain, vanité, feuille de gypse, comptoir d'une
 * pièce) passe-t-il :
 *   - par une PORTE (largeur × hauteur libres), debout, basculé ou en diagonale, porte retirée ou non ;
 *   - dans un COULOIR avec un virage à 90° (problème du canapé : longueur maximale selon les deux largeurs, en
 *     profitant de la hauteur du plafond pour redresser l'objet) ;
 *   - dans son EMPLACEMENT (alcôve du bain, espace du frigo avec ses dégagements).
 * Résultat : oui / de justesse / non, la marge en mm et le point de blocage.
 *
 * Simplifications dites franchement : l'épaisseur du cadre de porte est négligée (une porte est une ouverture
 * mince) ; dans le virage, l'objet se déplace à plat ou redressé en bloc (pas de rotation combinée en 3D, un
 * peu pessimiste) ; les dimensions du catalogue sont des tailles TYPES à remplacer par celles du modèle choisi.
 */

import type { ElementSaisie, FicheSaisie } from "../types";
import { enPo, po } from "./commun";

export type Verdict = "oui" | "justesse" | "non";
export const LIBELLE_VERDICT: Record<Verdict, string> = { oui: "Ça passe", justesse: "De justesse", non: "Ça ne passe pas" };

/** Sous cette marge (mm), le passage est « de justesse » : 1/2 po (mains, couverture de déménagement). */
export const MARGE_JUSTESSE_MM = 13;
/**
 * Porte laissée sur ses pentures : le battant ouvert à 90° mange son épaisseur dans l'ouverture (porte intérieure
 * de 1 3/8 po ≈ 35 mm). Repère usuel ; une porte extérieure (1 3/4 po) en mange plus.
 */
export const EPAISSEUR_BATTANT_MM = 35;

export interface ObjetAPasser {
  cle: string;
  libelle: string;
  largeurMm: number;
  profondeurMm: number;
  hauteurMm: number;
  /** Vrai = on peut le coucher ou le basculer sur un côté (bain, feuille, comptoir) ; faux = il reste debout (frigo). */
  peutCoucher: boolean;
  note?: string;
}

/**
 * Catalogue d'objets COURANTS (tailles types, modifiables à l'écran). Sources : fiches de fabricants courantes
 * (électros, bains d'alcôve) et formats standards (gypse, comptoir). À remplacer par le modèle réel.
 */
export const OBJETS_COURANTS: readonly ObjetAPasser[] = [
  { cle: "frigo-36", libelle: "Réfrigérateur 36 po", largeurMm: po(36), profondeurMm: po(29), hauteurMm: po(70), peutCoucher: false, note: "Profondeur portes retirées (environ 29 po) ; avec les portes, compter 34 à 36 po." },
  { cle: "frigo-30", libelle: "Réfrigérateur 30 po", largeurMm: po(30), profondeurMm: po(29), hauteurMm: po(67), peutCoucher: false, note: "Profondeur portes retirées." },
  { cle: "cuisiniere-30", libelle: "Cuisinière 30 po", largeurMm: po(30), profondeurMm: po(26), hauteurMm: po(36), peutCoucher: false },
  { cle: "lave-vaisselle-24", libelle: "Lave-vaisselle 24 po", largeurMm: po(24), profondeurMm: po(24), hauteurMm: po(34.5), peutCoucher: true },
  { cle: "laveuse", libelle: "Laveuse frontale", largeurMm: po(27), profondeurMm: po(31), hauteurMm: po(39), peutCoucher: false },
  { cle: "bain-60x30", libelle: "Bain d'alcôve 60 × 30 po", largeurMm: po(60), profondeurMm: po(30), hauteurMm: po(18), peutCoucher: true },
  { cle: "bain-60x32", libelle: "Bain d'alcôve 60 × 32 po", largeurMm: po(60), profondeurMm: po(32), hauteurMm: po(20), peutCoucher: true },
  { cle: "base-douche-60x32", libelle: "Base de douche 60 × 32 po", largeurMm: po(60), profondeurMm: po(32), hauteurMm: po(4), peutCoucher: true },
  { cle: "vanite-36", libelle: "Vanité 36 po", largeurMm: po(36), profondeurMm: po(21), hauteurMm: po(34), peutCoucher: true },
  { cle: "vanite-48", libelle: "Vanité 48 po", largeurMm: po(48), profondeurMm: po(22), hauteurMm: po(34), peutCoucher: true },
  { cle: "gypse-4x8", libelle: "Feuille de gypse 4 × 8", largeurMm: po(48), profondeurMm: po(0.5), hauteurMm: po(96), peutCoucher: true },
  { cle: "gypse-4x12", libelle: "Feuille de gypse 4 × 12", largeurMm: po(48), profondeurMm: po(0.5), hauteurMm: po(144), peutCoucher: true },
  { cle: "caisson-36", libelle: "Caisson du bas 36 po (monté)", largeurMm: po(36), profondeurMm: po(24), hauteurMm: po(34.5), peutCoucher: true },
];

/** Comptoir d'une seule pièce de longueur L (profondeur 25 1/2 po, épaisseur 1 1/2 po par défaut). */
export function objetComptoir(longueurMm: number, profondeurMm = po(25.5), epaisseurMm = po(1.5)): ObjetAPasser {
  return { cle: "comptoir", libelle: `Comptoir d'une pièce de ${enPo(longueurMm)}`, largeurMm: longueurMm, profondeurMm, hauteurMm: epaisseurMm, peutCoucher: true, note: "Se porte sur la tranche : vérifier aussi qu'il ne casse pas en torsion (pierre)." };
}

export interface ResultatEtape {
  verdict: Verdict;
  /** Marge (mm) de la meilleure façon de passer ; négative = ce qui manque. */
  margeMm: number;
  /** Comment l'objet passe (ou la moins mauvaise façon). */
  facon: string;
  /** Phrase claire. */
  phrase: string;
}

export const verdictDeMarge = (marge: number, justesse = MARGE_JUSTESSE_MM): Verdict => (marge < 0 ? "non" : marge < justesse ? "justesse" : "oui");

// ── Géométrie de base ───────────────────────────────────────────────────────────────────────────────

/**
 * Un rectangle a × b, qu'on peut tourner dans son plan, entre-t-il dans un cadre L × H ? Renvoie la meilleure
 * marge (min des deux jeux) et l'angle (degrés) qui la donne. Balayage fin de 0 à 90° : robuste et assez précis.
 */
export function rectangleDansCadre(a: number, b: number, L: number, H: number, rotation = true): { margeMm: number; angle: number } {
  let meilleur = { margeMm: -Infinity, angle: 0 };
  const pas = rotation ? 900 : 0;
  for (let k = 0; k <= pas; k++) {
    const t = ((k / 900) * Math.PI) / 2;
    const c = Math.cos(t), s = Math.sin(t);
    // Deux sens possibles du rectangle dans le cadre.
    for (const [p, q] of [[a, b], [b, a]] as const) {
      const w = p * c + q * s, h = p * s + q * c;
      const marge = Math.min(L - w, H - h);
      if (marge > meilleur.margeMm) meilleur = { margeMm: marge, angle: (t * 180) / Math.PI };
    }
  }
  return meilleur;
}

/**
 * Longueur maximale d'un objet de LARGEUR w (au sol) qu'on fait tourner à plat dans un virage à 90° entre deux
 * couloirs de largeurs A et B (problème du canapé, objet rectangulaire) :
 *   L(θ) = A / cos θ + B / sin θ − w / (sin θ · cos θ), minimum sur θ ∈ ]0, π/2[.
 * Renvoie 0 si l'objet est plus large qu'un des couloirs.
 */
export function longueurMaxVirage(A: number, B: number, w: number): number {
  if (w >= A || w >= B) return 0;
  let min = Infinity;
  for (let k = 1; k < 2000; k++) {
    const t = ((k / 2000) * Math.PI) / 2;
    const s = Math.sin(t), c = Math.cos(t);
    const L = A / c + B / s - w / (s * c);
    if (L < min) min = L;
  }
  return Math.max(0, min);
}

// ── Étapes du trajet ────────────────────────────────────────────────────────────────────────────────

export interface Porte { largeurMm: number; hauteurMm: number; nom?: string }

/** Ouverture utile d'une porte : battant retiré ou non. */
export function ouvertureUtile(p: Porte, porteRetiree: boolean, epaisseurBattantMm = EPAISSEUR_BATTANT_MM): { largeurMm: number; hauteurMm: number } {
  return { largeurMm: p.largeurMm - (porteRetiree ? 0 : epaisseurBattantMm), hauteurMm: p.hauteurMm };
}

/**
 * Passage d'une porte. La section qui passe dans l'ouverture est formée de deux des trois dimensions de l'objet
 * (la troisième suit le sens du déplacement). Debout : la hauteur reste verticale, sans rotation. Si l'objet peut
 * se coucher : toutes les sections, et la rotation dans le plan de la porte (en diagonale).
 */
export function passerPorte(o: ObjetAPasser, p: Porte, porteRetiree: boolean, justesse = MARGE_JUSTESSE_MM): ResultatEtape {
  const u = ouvertureUtile(p, porteRetiree);
  const nomPorte = p.nom?.trim() || "la porte";
  const essais: { marge: number; facon: string }[] = [];
  // Debout, de face puis de côté.
  for (const [w, nom] of [[o.largeurMm, "debout, de face"], [o.profondeurMm, "debout, de côté"]] as const) {
    essais.push({ marge: Math.min(u.largeurMm - w, u.hauteurMm - o.hauteurMm), facon: nom });
  }
  if (o.peutCoucher) {
    const sections: [number, number, string][] = [
      [o.largeurMm, o.hauteurMm, "largeur × hauteur"], [o.profondeurMm, o.hauteurMm, "profondeur × hauteur"], [o.largeurMm, o.profondeurMm, "largeur × profondeur"],
    ];
    for (const [a, b, nom] of sections) {
      const r = rectangleDansCadre(a, b, u.largeurMm, u.hauteurMm);
      const enDiag = r.angle > 1 && r.angle < 89;
      essais.push({ marge: r.margeMm, facon: enDiag ? `basculé en diagonale (${Math.round(r.angle)}°), section ${nom}` : `basculé, section ${nom}` });
    }
  }
  const meilleur = essais.reduce((m, e) => (e.marge > m.marge ? e : m));
  const marge = Math.round(meilleur.marge);
  const verdict = verdictDeMarge(marge, justesse);
  const etatPorte = porteRetiree ? "porte retirée" : "porte en place";
  const phrase = verdict === "non"
    ? `${o.libelle} ne passe pas par ${nomPorte} (${etatPorte}) : il manque ${enPo(-marge)}.${porteRetiree ? "" : " Essayez en retirant la porte."}`
    : `${o.libelle} passe par ${nomPorte} (${etatPorte}) ${meilleur.facon}, ${verdict === "justesse" ? "de justesse : " : "avec "}${enPo(marge)} de jeu.`;
  return { verdict, margeMm: marge, facon: meilleur.facon, phrase };
}

export interface Virage { largeurAvantMm: number; largeurApresMm: number; plafondMm: number | null; nom?: string }

/**
 * Passage d'un virage à 90° dans un couloir. Pour chaque façon de tenir l'objet (quelle dimension est sa longueur,
 * laquelle est au sol en travers, laquelle est verticale), on compare la longueur à la longueur maximale du virage.
 * Avec le plafond connu, l'objet peut être redressé dans le coin : sa longueur projetée au sol devient
 * √(L² − hauteur disponible²), où la hauteur disponible = plafond − sa dimension verticale.
 */
export function passerVirage(o: ObjetAPasser, v: Virage, justesse = MARGE_JUSTESSE_MM): ResultatEtape {
  const d = [o.largeurMm, o.profondeurMm, o.hauteurMm];
  const permutations: [number, number, number][] = o.peutCoucher
    ? [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
    : [[0, 1, 2], [1, 0, 2]]; // debout : la hauteur reste verticale
  const noms = ["la largeur", "la profondeur", "la hauteur"];
  let meilleur: { marge: number; facon: string } = { marge: -Infinity, facon: "" };
  for (const [iL, iW, iH] of permutations) {
    const L = d[iL], w = d[iW], h = d[iH];
    if (v.plafondMm !== null && h > v.plafondMm) continue;
    const Lmax = longueurMaxVirage(v.largeurAvantMm, v.largeurApresMm, w);
    let marge = Math.min(Lmax - L, v.plafondMm === null ? Infinity : v.plafondMm - h);
    let facon = `à plat, ${noms[iL]} dans le sens du couloir`;
    // Redressé d'un angle φ dans le coin : au sol il ne prend plus que L·cos φ + h·sin φ, mais monte à
    // L·sin φ + h·cos φ, qui doit rester sous le plafond.
    if (v.plafondMm !== null && o.peutCoucher && Lmax > 0) {
      for (let k = 1; k <= 90; k++) {
        const f = (k * Math.PI) / 180;
        const monte = L * Math.sin(f) + h * Math.cos(f);
        if (monte > v.plafondMm) continue;
        const m = Math.min(Lmax - (L * Math.cos(f) + h * Math.sin(f)), v.plafondMm - monte);
        if (m > marge) { marge = m; facon = `redressé d'environ ${k}° vers le plafond dans le coin, ${noms[iL]} en longueur`; }
      }
    }
    // Plus large que le couloir : impossible de cette façon.
    if (w >= v.largeurAvantMm || w >= v.largeurApresMm) marge = Math.min(v.largeurAvantMm, v.largeurApresMm) - w;
    if (marge > meilleur.marge) meilleur = { marge, facon };
  }
  const nom = v.nom?.trim() || "le virage du couloir";
  if (meilleur.marge === -Infinity) {
    return { verdict: "non", margeMm: Math.round((v.plafondMm ?? 0) - Math.min(...d)), facon: "", phrase: `${o.libelle} est plus haut que le plafond de ${nom}.` };
  }
  const marge = Math.round(meilleur.marge);
  const verdict = verdictDeMarge(marge, justesse);
  const phrase = verdict === "non"
    ? `${o.libelle} ne tourne pas dans ${nom} (couloirs de ${enPo(v.largeurAvantMm)} et ${enPo(v.largeurApresMm)}) : il manque ${enPo(-marge)}.`
    : `${o.libelle} tourne dans ${nom} ${meilleur.facon}, ${verdict === "justesse" ? "de justesse : " : "avec "}${enPo(marge)} de jeu.`;
  return { verdict, margeMm: marge, facon: meilleur.facon, phrase };
}

/** Couloir droit : l'objet passe-t-il en largeur (à plat ou debout) ? */
export function passerCouloir(o: ObjetAPasser, largeurMm: number, plafondMm: number | null, justesse = MARGE_JUSTESSE_MM): ResultatEtape {
  const essais: { marge: number; facon: string }[] = [];
  const d = [o.largeurMm, o.profondeurMm, o.hauteurMm];
  const cas: [number, number, string][] = o.peutCoucher
    ? [[0, 2, "debout"], [1, 2, "debout, de côté"], [0, 1, "à plat"], [1, 0, "à plat"], [2, 0, "sur la tranche"], [2, 1, "sur la tranche"]]
    : [[0, 2, "debout"], [1, 2, "debout, de côté"]];
  for (const [iW, iH, facon] of cas) {
    const margeH = plafondMm === null ? Infinity : plafondMm - d[iH];
    essais.push({ marge: Math.min(largeurMm - d[iW], margeH), facon });
  }
  const m = essais.reduce((a, b) => (b.marge > a.marge ? b : a));
  const marge = Math.round(m.marge);
  const verdict = verdictDeMarge(marge, justesse);
  return { verdict, margeMm: marge, facon: m.facon, phrase: verdict === "non" ? `${o.libelle} est trop large pour le couloir de ${enPo(largeurMm)} : il manque ${enPo(-marge)}.` : `${o.libelle} passe dans le couloir de ${enPo(largeurMm)} ${m.facon}, avec ${enPo(marge)} de jeu.` };
}

// ── Emplacement final ───────────────────────────────────────────────────────────────────────────────

/** Dégagements à laisser autour d'un objet dans son emplacement (mm). */
export interface Degagements { cotes: number; arriere: number; dessus: number }

/**
 * Dégagements usuels demandés par les fabricants (à valider sur la fiche du modèle) :
 *   frigo : 1/8 po de chaque côté (1/4 po au total ici par côté pour sortir l'appareil), 1 po derrière, 1 po dessus ;
 *   bain d'alcôve : 1/8 po de jeu total (le bain se pose mur à mur, la bride contre les montants) ;
 *   vanité : 1/4 po de chaque côté pour la poser sans abîmer le mur.
 */
export const DEGAGEMENTS_USUELS: Record<string, Degagements> = {
  frigo: { cotes: po(0.25), arriere: po(1), dessus: po(1) },
  bain: { cotes: po(1 / 16), arriere: 0, dessus: 0 },
  vanite: { cotes: po(0.25), arriere: 0, dessus: 0 },
  aucun: { cotes: 0, arriere: 0, dessus: 0 },
};

export interface Emplacement { largeurMm: number; profondeurMm: number | null; hauteurMm: number | null; nom?: string }

export function entrerEmplacement(o: ObjetAPasser, e: Emplacement, d: Degagements, justesse = MARGE_JUSTESSE_MM): ResultatEtape & { manque: string | null } {
  const margeL = e.largeurMm - (o.largeurMm + 2 * d.cotes);
  const margeP = e.profondeurMm === null ? Infinity : e.profondeurMm - (o.profondeurMm + d.arriere);
  const margeH = e.hauteurMm === null ? Infinity : e.hauteurMm - (o.hauteurMm + d.dessus);
  const marge = Math.round(Math.min(margeL, margeP, margeH));
  const sens = marge === Math.round(margeL) ? "en largeur" : marge === Math.round(margeP) ? "en profondeur" : "en hauteur";
  const verdict = verdictDeMarge(marge, justesse);
  const nom = e.nom?.trim() || "l'emplacement";
  const phrase = verdict === "non"
    ? `${o.libelle} n'entre pas dans ${nom} : il manque ${enPo(-marge)} ${sens} (dégagements compris).`
    : `${o.libelle} entre dans ${nom}${verdict === "justesse" ? " de justesse" : ""} : ${enPo(marge)} de jeu ${sens}, dégagements compris.`;
  return { verdict, margeMm: marge, facon: sens, phrase, manque: verdict === "non" ? sens : null };
}

// ── Trajet complet ──────────────────────────────────────────────────────────────────────────────────

export type EtapeTrajet =
  | { genre: "porte"; porte: Porte; porteRetiree: boolean; cible?: string | null }
  | { genre: "couloir"; largeurMm: number; plafondMm: number | null; nom?: string }
  | { genre: "virage"; virage: Virage }
  | { genre: "emplacement"; emplacement: Emplacement; degagements: Degagements; cible?: string | null };

export interface ResultatTrajet {
  verdict: Verdict;
  /** Plus petite marge du trajet. */
  margeMm: number;
  etapes: (ResultatEtape & { rang: number; etape: EtapeTrajet })[];
  /** Première étape qui bloque (verdict « non ») ; sinon la plus serrée. */
  blocage: { rang: number; phrase: string } | null;
}

export function verifierTrajet(o: ObjetAPasser, etapes: EtapeTrajet[], justesse = MARGE_JUSTESSE_MM): ResultatTrajet {
  const res = etapes.map((e, rang) => {
    const r = e.genre === "porte" ? passerPorte(o, e.porte, e.porteRetiree, justesse)
      : e.genre === "couloir" ? passerCouloir(o, e.largeurMm, e.plafondMm, justesse)
      : e.genre === "virage" ? passerVirage(o, e.virage, justesse)
      : entrerEmplacement(o, e.emplacement, e.degagements, justesse);
    return { ...r, rang, etape: e };
  });
  if (!res.length) return { verdict: "oui", margeMm: Infinity, etapes: [], blocage: null };
  const pire = res.reduce((a, b) => (b.margeMm < a.margeMm ? b : a));
  const bloque = res.find((r) => r.verdict === "non");
  const verdict: Verdict = bloque ? "non" : res.some((r) => r.verdict === "justesse") ? "justesse" : "oui";
  return {
    verdict, margeMm: pire.margeMm, etapes: res,
    blocage: bloque ? { rang: bloque.rang, phrase: bloque.phrase } : verdict === "justesse" ? { rang: pire.rang, phrase: pire.phrase } : null,
  };
}

// ── Lien avec la fiche ──────────────────────────────────────────────────────────────────────────────

export interface PorteDeFiche extends Porte { ref: string; cible: string; /** Hauteur supposée (80 po) faute de mesure. */ hauteurSupposee: boolean }

/** Hauteur d'une porte non mesurée : 80 po (porte intérieure courante), dite « supposée ». */
export const HAUTEUR_PORTE_DEFAUT_MM = po(80);

/** Portes et ouvertures de la fiche dont la largeur est connue (les autres ne servent à rien ici). */
export function portesDeLaFiche(fiche: Pick<FicheSaisie, "elements" | "murs">): PorteDeFiche[] {
  const murs = new Map(fiche.murs.map((m, i) => [m.ref, m.nom?.trim() || `Mur ${i + 1}`]));
  return fiche.elements
    .filter((e): e is ElementSaisie => (e.type === "PORTE" || e.type === "OUVERTURE") && e.largeur.mm !== null)
    .map((e) => ({
      ref: e.ref,
      cible: `element:${e.ref}`,
      nom: e.nom?.trim() || `${e.type === "PORTE" ? "Porte" : "Ouverture"}${e.murRef && murs.has(e.murRef) ? ` (${murs.get(e.murRef)})` : ""}`,
      largeurMm: e.largeur.mm!,
      hauteurMm: e.hauteur.mm ?? HAUTEUR_PORTE_DEFAUT_MM,
      hauteurSupposee: e.hauteur.mm === null,
    }));
}
