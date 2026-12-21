/**
 * T12.8 / R21 — Mesures d'estimation tirées d'un relevé de pièces (FichePiece). Module PUR.
 * Les états se propagent : une mesure ESTIMEE (ou une valeur par défaut faute de mesure) rend la quantité
 * « estimée » → la ligne d'estimation est marquée « à mesurer sur place ».
 *
 * Une fiche de pièce décrit l'ÉTAT EXISTANT (relevé chez le client), jamais un nouveau plan : ses armoires
 * et vanités ne donnent JAMAIS une quantité « à installer » (caissons, vanités). Le comptoir reste calculé
 * comme avant (décision d'Jean, 2026-11-17).
 *
 * « Armoires existantes à démolir » (pi lin.) : quantité PROPOSÉE à l'estimateur, tirée des armoires, vanités,
 * îlot et péninsule de la pièce. Elle n'est reliée à AUCUN assemblage (absente de PARAMETRES_DEPUIS_RELEVE) :
 * elle n'ajoute jamais seule une ligne ni un prix ; l'estimateur la reprend ou non (décision d'Jean, 2026-11-18).
 */
import { aireEtPerimetre, calculerForme, correctionCourbes, estFormeLibre } from "@/lib/fiches/forme";
import { calculerRampant, hauteurDuMur, hauteurMoyennePlafond, type FicheSaisie, type Mesure, type TypeElementPiece } from "@/lib/fiches/types";

export type EtatQuantite = "MESUREE" | "ESTIMEE";
export interface QuantiteReleve { valeur: number; unite: string; etat: EtatQuantite; detail?: string }
export type CleReleve =
  | "surfacePlancher" | "perimetre" | "surfaceMurs" | "surfacePlafond" | "surfaceMursEtPlafond"
  | "longueurComptoir" | "surfaceComptoir" | "plinthes" | "armoiresADemolir"
  | "mursADemolir" | "mursAConstruire";

const MM_PAR_PI = 304.8;
const MM2_PAR_PI2 = MM_PAR_PI * MM_PAR_PI;
const r1 = (x: number) => Math.round(x * 10) / 10;
const VECTEUR = { E: [1, 0], S: [0, 1], O: [-1, 0], N: [0, -1] } as const;

/** Valeurs par défaut (mm) quand une dimension n'est pas mesurée : la quantité devient « estimée ». */
export const DEFAUTS_MM = {
  plafond: 2440,
  ouverture: { PORTE: [810, 2030], FENETRE: [900, 1200], OUVERTURE: [900, 2030] } as Record<string, [number, number]>,
  largeurArmoire: 610,
  profondeurComptoir: 648, // 25,5 po
};
const OUVERTURES: ReadonlySet<TypeElementPiece> = new Set(["PORTE", "FENETRE", "OUVERTURE"]);
const COMPTOIRS: ReadonlySet<TypeElementPiece> = new Set(["ARMOIRE_BASSE", "ILOT", "PENINSULE"]);
/** Armoires EXISTANTES (à démolir le cas échéant) : groupe affiché dans le détail, largeur par défaut (mm). */
const A_DEMOLIR: Partial<Record<TypeElementPiece, { groupe: string; defaut: number }>> = {
  ARMOIRE_BASSE: { groupe: "bas", defaut: 610 }, ARMOIRE_HAUTE: { groupe: "haut", defaut: 610 },
  GARDE_MANGER: { groupe: "pleine hauteur", defaut: 610 }, VANITE: { groupe: "vanité", defaut: 914 },
  ILOT: { groupe: "îlot", defaut: 1829 }, PENINSULE: { groupe: "péninsule", defaut: 1524 },
};
const GROUPES_DEMOLITION = ["bas", "haut", "pleine hauteur", "vanité", "îlot", "péninsule"];

const mesuree = (m: Mesure | undefined) => !!m && m.mm !== null && m.etat === "CONFIRMEE";
const valeurOu = (m: Mesure | undefined, defaut: number) => (m && m.mm !== null ? m.mm : defaut);

export interface ResultatReleve {
  quantites: Partial<Record<CleReleve, QuantiteReleve>>;
  /** Pourquoi une quantité manque (mur non mesuré…). */
  manques: string[];
}

export function quantitesDepuisReleve(f: FicheSaisie): ResultatReleve {
  const q: ResultatReleve["quantites"] = {};
  const manques: string[] = [];
  const murs = f.murs;
  const mursOk = murs.length >= 3 && murs.every((m) => m.longueur.mm !== null);
  const mursConfirmes = mursOk && murs.every((m) => m.longueur.etat === "CONFIRMEE");
  // Plafond en pente ou cathédrale : les murs se comptent à la hauteur MOYENNE (haute + basse) / 2.
  const enPente = !!f.plafond && f.plafond.forme !== "PLAT";
  const plafondMm = hauteurMoyennePlafond(f, DEFAUTS_MM.plafond);
  const plafondConfirme = mesuree(f.hauteurPlafond) && (!enPente || mesuree(f.plafond!.bas));
  // Murs courbes : l'arc est plus long que la corde mesurée, et la pièce gagne (ou perd) le segment.
  const courbes = correctionCourbes(murs);
  const longueurMur = (m: (typeof murs)[number]) => m.longueur.mm! + courbes.longueurEnPlus[murs.indexOf(m)];

  if (!mursOk) manques.push(murs.length < 3 ? "contour de la pièce non relevé (au moins 3 murs)" : "longueur d'au moins un mur non mesurée");
  else {
    // Contour orthogonal, sens horaire : aire par la formule du lacet ; un contour non fermé reste « estimé ».
    let x = 0, y = 0, aire = 0, perimetre = 0;
    let ferme: boolean;
    // Mur en biais, angle relevé ou diagonale : contour ajusté par le moteur (fermé par construction).
    const forme = estFormeLibre(f) ? calculerForme(f) : null;
    if (forme) {
      const mesure = aireEtPerimetre(forme.moteur.coins);
      aire = mesure.aireMm2 * 2;
      perimetre = murs.reduce((t, m) => t + m.longueur.mm!, 0);
      ferme = forme.moteur.pireEcart < 50; // mesures qui concordent à 5 cm près
    } else {
      for (const m of murs) {
        const [dx, dy] = VECTEUR[m.direction];
        const nx = x + dx * m.longueur.mm!, ny = y + dy * m.longueur.mm!;
        aire += x * ny - nx * y;
        perimetre += m.longueur.mm!;
        x = nx; y = ny;
      }
      ferme = Math.abs(x) < 50 && Math.abs(y) < 50; // 5 cm de tolérance
    }
    const etatSol: EtatQuantite = mursConfirmes && ferme ? "MESUREE" : "ESTIMEE";
    perimetre += courbes.longueurEnPlus.reduce((t, v) => t + v, 0);
    const plancher = Math.max(0, Math.abs(aire / 2) + courbes.aireMm2) / MM2_PAR_PI2;
    q.surfacePlancher = { valeur: r1(plancher), unite: "pi²", etat: etatSol, ...(ferme ? {} : { detail: forme ? "mesures qui ne concordent pas" : "contour non fermé" }) };
    q.surfacePlafond = enPente
      ? { valeur: q.surfacePlancher.valeur, unite: "pi²", etat: "ESTIMEE", detail: "plafond en pente : surface réelle un peu plus grande que le plancher" }
      : { ...q.surfacePlancher };
    // Murs nains : le rampant remplace la bande de plafond plat qu'il couvre (longueur × avancée au sol).
    const nains = murs.filter((m) => m.genre === "NAIN" && m.statut !== "A_DEMOLIR");
    if (nains.length && !enPente) {
      let enPlus = 0, complet = true;
      for (const m of nains) {
        const r = calculerRampant(m.hauteur?.mm, f.hauteurPlafond.mm, m.rampantMm);
        if (!r) { complet = false; continue; }
        enPlus += m.longueur.mm! * (m.rampantMm! - r.avanceeMm);
      }
      q.surfacePlafond = {
        valeur: r1(plancher + enPlus / MM2_PAR_PI2), unite: "pi²",
        etat: complet && etatSol === "MESUREE" && mesuree(f.hauteurPlafond) ? "MESUREE" : "ESTIMEE",
        detail: complet ? "rampants compris" : "rampant à mesurer (hauteur du mur nain, hauteur du plafond et longueur de la pente)",
      };
    }
    q.perimetre = { valeur: r1(perimetre / MM_PAR_PI), unite: "pi lin.", etat: mursConfirmes ? "MESUREE" : "ESTIMEE" };

    // Murs nets = périmètre × hauteur − ouvertures (porte, fenêtre, ouverture).
    let ouvertures = 0, ouverturesEstimees = false, largeurPortes = 0;
    for (const e of f.elements.filter((x) => OUVERTURES.has(x.type))) {
      const [l, h] = DEFAUTS_MM.ouverture[e.type];
      if (!mesuree(e.largeur) || !mesuree(e.hauteur)) ouverturesEstimees = true;
      ouvertures += valeurOu(e.largeur, l) * valeurOu(e.hauteur, h);
      if (e.type !== "FENETRE") largeurPortes += valeurOu(e.largeur, l);
    }
    // Surface des murs QUI RESTENT : une limite ouverte ne compte pas, un demi-mur compte pour sa hauteur,
    // un mur à démolir sort du calcul (il part) et va dans « murs à démolir ».
    const restent = murs.filter((m) => m.statut !== "A_DEMOLIR");
    const brutMurs = restent.reduce((t, m) => t + longueurMur(m) * hauteurDuMur(m, plafondMm), 0);
    const hauteursSupposees = restent.some((m) => (m.genre === "DEMI" || m.genre === "NAIN") && !mesuree(m.hauteur));
    const longueurPlinthes = restent.filter((m) => m.genre !== "OUVERT").reduce((t, m) => t + longueurMur(m), 0);
    const etatMurs: EtatQuantite = mursConfirmes && plafondConfirme && !ouverturesEstimees && !hauteursSupposees ? "MESUREE" : "ESTIMEE";
    const murNet = Math.max(0, (brutMurs - ouvertures) / MM2_PAR_PI2);
    for (const [cle, statut] of [["mursADemolir", "A_DEMOLIR"], ["mursAConstruire", "A_CONSTRUIRE"]] as const) {
      const concernes = murs.filter((m) => m.statut === statut && m.genre !== "OUVERT");
      if (!concernes.length) continue;
      const longueur = concernes.reduce((t, m) => t + longueurMur(m), 0);
      const surface = concernes.reduce((t, m) => t + longueurMur(m) * hauteurDuMur(m, plafondMm), 0);
      const porteurs = concernes.filter((m) => m.nature === "PORTEUR").length;
      q[cle] = {
        valeur: r1(longueur / MM_PAR_PI), unite: "pi lin.", etat: mursConfirmes && plafondConfirme ? "MESUREE" : "ESTIMEE",
        detail: `${String(r1(surface / MM2_PAR_PI2)).replace(".", ",")} pi² de mur${porteurs ? ` — dont ${porteurs} mur${porteurs > 1 ? "s" : ""} PORTEUR${porteurs > 1 ? "S" : ""}` : ""}`,
      };
    }
    q.surfaceMurs = { valeur: r1(murNet), unite: "pi²", etat: etatMurs, ...(plafondConfirme ? (enPente ? { detail: "plafond en pente : hauteur moyenne" } : {}) : { detail: enPente ? "plafond en pente : hauteur basse à mesurer" : "hauteur de plafond par défaut (8 pi)" }) };
    q.surfaceMursEtPlafond = { valeur: r1(murNet + plancher), unite: "pi²", etat: etatMurs === "MESUREE" && etatSol === "MESUREE" ? "MESUREE" : "ESTIMEE" };
    q.plinthes = { valeur: r1(Math.max(0, longueurPlinthes - largeurPortes) / MM_PAR_PI), unite: "pi lin.", etat: mursConfirmes && !ouverturesEstimees ? "MESUREE" : "ESTIMEE" };
  }

  // Armoires et vanités de la pièce = EXISTANTES : aucun compte « à installer ». Comptoir : inchangé.
  const comptoirs = f.elements.filter((e) => COMPTOIRS.has(e.type));
  if (comptoirs.length) {
    const estime = comptoirs.some((e) => !mesuree(e.largeur) || !mesuree(e.profondeur));
    const longueur = comptoirs.reduce((s, e) => s + valeurOu(e.largeur, DEFAUTS_MM.largeurArmoire), 0);
    const surface = comptoirs.reduce((s, e) => s + valeurOu(e.largeur, DEFAUTS_MM.largeurArmoire) * valeurOu(e.profondeur, DEFAUTS_MM.profondeurComptoir), 0);
    q.longueurComptoir = { valeur: r1(longueur / MM_PAR_PI), unite: "pi lin.", etat: estime ? "ESTIMEE" : "MESUREE" };
    q.surfaceComptoir = { valeur: r1(surface / MM2_PAR_PI2), unite: "pi²", etat: estime ? "ESTIMEE" : "MESUREE" };
  }
  // Armoires existantes à démolir (PROPOSÉ, jamais relié tout seul à une ligne ni à un prix).
  const aDemolir = f.elements.filter((e) => A_DEMOLIR[e.type]);
  if (aDemolir.length) {
    const parGroupe = new Map<string, number>();
    for (const e of aDemolir) {
      const { groupe, defaut } = A_DEMOLIR[e.type]!;
      parGroupe.set(groupe, (parGroupe.get(groupe) ?? 0) + valeurOu(e.largeur, defaut));
    }
    const total = [...parGroupe.values()].reduce((s, v) => s + v, 0);
    const estime = aDemolir.some((e) => !mesuree(e.largeur));
    q.armoiresADemolir = {
      valeur: r1(total / MM_PAR_PI), unite: "pi lin.", etat: estime ? "ESTIMEE" : "MESUREE",
      detail: GROUPES_DEMOLITION.filter((g) => parGroupe.has(g)).map((g) => `${g} ${String(r1(parGroupe.get(g)! / MM_PAR_PI)).replace(".", ",")} pi`).join(", "),
    };
  }
  return { quantites: q, manques };
}

/**
 * Paramètre d'assemblage ← quantité du relevé. Seuls ces paramètres sont remplis ; les autres (choix du
 * matériau, options) restent tels quels.
 */
export const PARAMETRES_DEPUIS_RELEVE: Record<string, Record<string, CleReleve>> = {
  DEMOLITION_PLANCHER: { surface: "surfacePlancher" },
  CERAMIQUE_PLANCHER: { surface: "surfacePlancher" },
  PLANCHER_FLOTTANT: { surface: "surfacePlancher", plinthes: "plinthes" },
  GYPSE_JOINTS_PEINTURE: { surface: "surfaceMurs" },
  PEINTURE_MURS: { surface: "surfaceMursEtPlafond" },
  COMPTOIR_QUARTZ: { surface: "surfaceComptoir" },
};

/** Mesures d'une ligne depuis le relevé : valeurs à écrire + paramètres dont la valeur n'est qu'estimée. */
export function mesuresPourAssemblage(
  assemblyCode: string,
  r: { quantites: Partial<Record<string, QuantiteReleve>> },
  cartes: Record<string, Record<string, string>> = PARAMETRES_DEPUIS_RELEVE,
): { mesures: Record<string, number>; estimees: string[]; manquants: string[] } | null {
  const carte = cartes[assemblyCode];
  if (!carte) return null;
  const mesures: Record<string, number> = {};
  const estimees: string[] = [], manquants: string[] = [];
  for (const [param, cle] of Object.entries(carte)) {
    const v = r.quantites[cle];
    if (!v) { manquants.push(param); continue; }
    mesures[param] = v.valeur;
    if (v.etat === "ESTIMEE") estimees.push(param);
  }
  return { mesures, estimees, manquants };
}

/** Référence gardée dans EstimateLine.sourceRef pour une ligne remplie depuis le relevé. */
export interface RefReleve { ficheId: string; nom: string; estimees: string[] }
export function lireRefReleve(sourceMesure: string, sourceRef: string | null): RefReleve | null {
  if (sourceMesure !== "RELEVE" || !sourceRef) return null;
  try {
    const r = JSON.parse(sourceRef) as RefReleve;
    return typeof r.ficheId === "string" ? { ficheId: r.ficheId, nom: String(r.nom ?? ""), estimees: Array.isArray(r.estimees) ? r.estimees.map(String) : [] } : null;
  } catch {
    return null;
  }
}
