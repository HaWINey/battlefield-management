/**
 * Relevé guidé (lot D) — EXISTANT À DÉMOLIR : quantités de démolition et de rebuts tirées de la fiche. Module PUR.
 *
 *   - murs « À DÉMOLIR » : pi² (une face, ouvertures déduites) et pi linéaires ;
 *   - armoires, vanités, îlot, péninsule et comptoirs existants : pi linéaires (si on refait la pièce) ;
 *   - éléments marqués « à démolir » (note, nom, ou marque du relevé guidé) et ceux posés dans un mur démoli :
 *     à l'unité ;
 *   - volume de rebuts en verges cubes et nombre de conteneurs.
 *
 * Toutes les hypothèses sont des PARAMÈTRES (modifiables) et sont écrites en clair dans le résultat. Une
 * dimension qui manque prend une valeur courante et rend la ligne « estimée » ; rien n'est inventé en silence.
 * Aucun prix ici : ce sont des quantités, que l'estimateur reprend ou non.
 */
import { estArmoire } from "../croquis-elements";
import { CATALOGUE_ELEMENTS, hauteurDuMur, type ElementSaisie, type FicheSaisie, type TypeElementPiece } from "../types";
import { marqueADemolir } from "./marques";

const MM_PAR_PI = 304.8;
const PI3_PAR_VG3 = 27;

export interface HypothesesDemolition {
  /** Armoires, vanités, îlot, péninsule et comptoirs existants comptés comme démolis (rénovation complète). */
  armoiresExistantesADemolir: boolean;
  /** Épaisseur d'une cloison démolie, revêtements compris (2x4 + gypse des deux côtés ≈ 4 1/2 po). */
  epaisseurCloisonMm: number;
  /** Foisonnement : un mur démoli prend plus de place en vrac qu'en place. */
  foisonnement: number;
  /** Rebuts en vg³ par pied linéaire, une fois défaits (caissons écrasés). */
  vg3ParPiLin: { bas: number; haut: number; pleineHauteur: number; vanite: number; ilot: number; comptoir: number };
  /** Rebuts en vg³ par élément démoli à l'unité. */
  vg3ParUnite: Partial<Record<TypeElementPiece, number>>;
  /** Pour un élément démoli à l'unité absent de la table. */
  vg3ParUniteDefaut: number;
  /** Conteneur loué (vg³) et remplissage utile (on ne remplit jamais à ras bord). */
  capaciteConteneurVg3: number;
  remplissageUtile: number;
  /** Plafond supposé s'il n'est pas mesuré. */
  plafondDefautMm: number;
}

export const HYPOTHESES_DEMOLITION_DEFAUT: HypothesesDemolition = {
  armoiresExistantesADemolir: true,
  epaisseurCloisonMm: 114,
  foisonnement: 1.5,
  vg3ParPiLin: { bas: 0.15, haut: 0.08, pleineHauteur: 0.3, vanite: 0.12, ilot: 0.25, comptoir: 0.03 },
  vg3ParUnite: { BAIN: 1, DOUCHE: 1, TOILETTE: 0.3, VANITE: 0.3, LINGERIE: 0.4, PORTE: 0.3, FENETRE: 0.25, OUVERTURE: 0.1, RADIATEUR: 0.2, REFRIGERATEUR: 1, CUISINIERE: 0.6, LAVE_VAISSELLE: 0.3, HOTTE: 0.15, EVIER: 0.1, COLONNE: 0.3, GAINE: 0.3, POUTRE: 0.3, RETOMBEE: 0.5, PLATEFORME: 0.5, ESCALIER: 2 },
  vg3ParUniteDefaut: 0.1,
  capaciteConteneurVg3: 20,
  remplissageUtile: 0.85,
  plafondDefautMm: 2438,
};

export type UniteDemolition = "pi²" | "pi lin." | "unité";
export interface LigneDemolition {
  cle: string;
  libelle: string;
  quantite: number;
  unite: UniteDemolition;
  /** Rebuts de cette ligne (vg³). */
  vg3: number;
  /** Vrai = une dimension manquait (valeur courante utilisée). */
  estimee: boolean;
  detail?: string;
  /** Références des murs ou éléments comptés. */
  refs: string[];
}
export interface ResultatDemolition {
  lignes: LigneDemolition[];
  totalVg3: number;
  conteneurs: number;
  capaciteConteneurVg3: number;
  estimee: boolean;
  /** Les hypothèses utilisées, en clair (à montrer avec le résultat). */
  hypotheses: string[];
  manques: string[];
}

const pi = (mm: number) => mm / MM_PAR_PI;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Groupes d'armoires existantes, avec leur largeur courante (mm) si elle manque. */
const GROUPES: { cle: keyof HypothesesDemolition["vg3ParPiLin"]; libelle: string; types: TypeElementPiece[]; defautMm: number }[] = [
  { cle: "bas", libelle: "Armoires du bas existantes", types: ["ARMOIRE_BASSE"], defautMm: 610 },
  { cle: "haut", libelle: "Armoires du haut existantes", types: ["ARMOIRE_HAUTE"], defautMm: 610 },
  { cle: "pleineHauteur", libelle: "Armoires pleine hauteur existantes", types: ["GARDE_MANGER"], defautMm: 610 },
  { cle: "vanite", libelle: "Vanités existantes", types: ["VANITE"], defautMm: 914 },
  { cle: "ilot", libelle: "Îlot et péninsule existants", types: ["ILOT", "PENINSULE"], defautMm: 1829 },
];
const AVEC_COMPTOIR: ReadonlySet<TypeElementPiece> = new Set(["ARMOIRE_BASSE", "VANITE", "ILOT", "PENINSULE"]);
const OUVERTURES: ReadonlySet<TypeElementPiece> = new Set(["PORTE", "FENETRE", "OUVERTURE"]);
const POINTS: ReadonlySet<TypeElementPiece> = new Set(["PRISE", "PRISE_240", "INTERRUPTEUR", "PLOMBERIE", "DRAIN", "GAZ", "VENTILATION"]);
const estArmoireOuIlot = (t: TypeElementPiece) => estArmoire(t) || t === "ILOT" || t === "PENINSULE";

export function quantitesDemolition(f: FicheSaisie, changements: Partial<HypothesesDemolition> = {}): ResultatDemolition {
  const h: HypothesesDemolition = { ...HYPOTHESES_DEMOLITION_DEFAUT, ...changements, vg3ParPiLin: { ...HYPOTHESES_DEMOLITION_DEFAUT.vg3ParPiLin, ...changements.vg3ParPiLin }, vg3ParUnite: { ...HYPOTHESES_DEMOLITION_DEFAUT.vg3ParUnite, ...changements.vg3ParUnite } };
  const lignes: LigneDemolition[] = [];
  const manques: string[] = [];
  const plafond = f.hauteurPlafond.mm ?? h.plafondDefautMm;
  const plafondSuppose = f.hauteurPlafond.mm === null;
  const nomMur = (i: number) => f.murs[i].nom?.trim() || `Mur ${i + 1}`;

  // ── Murs à démolir ──
  const demolis = f.murs.map((m, i) => ({ m, i })).filter(({ m }) => m.statut === "A_DEMOLIR" && m.genre !== "OUVERT");
  const mursDemolis = new Set(demolis.map(({ m }) => m.ref));
  if (demolis.length) {
    let pi2 = 0, piLin = 0, pi3 = 0, estimee = plafondSuppose;
    for (const { m, i } of demolis) {
      if (m.longueur.mm === null) { manques.push(`Longueur du ${nomMur(i)} (à démolir)`); estimee = true; continue; }
      const hauteur = hauteurDuMur(m, plafond);
      if ((m.genre === "DEMI" || m.genre === "NAIN") && (!m.hauteur || m.hauteur.mm === null)) estimee = true;
      if (!m.epaisseur || m.epaisseur.mm === null) estimee = true;
      const trousMm2 = f.elements
        .filter((e) => e.murRef === m.ref && OUVERTURES.has(e.type))
        .reduce((s, e) => {
          const l = e.largeur.mm ?? CATALOGUE_ELEMENTS[e.type].largeurType;
          const hh = e.hauteur.mm ?? (e.type === "FENETRE" ? 1219 : 2032);
          if (e.largeur.mm === null || e.hauteur.mm === null) estimee = true;
          return s + l * Math.min(hh, hauteur);
        }, 0);
      const net = Math.max(0, m.longueur.mm * hauteur - trousMm2) / (MM_PAR_PI * MM_PAR_PI);
      pi2 += net;
      piLin += pi(m.longueur.mm);
      pi3 += net * pi(m.epaisseur?.mm ?? h.epaisseurCloisonMm);
    }
    const refs = demolis.map(({ m }) => m.ref);
    if (piLin > 0) {
      lignes.push({ cle: "murs:surface", libelle: "Murs à démolir (surface d'une face, ouvertures déduites)", quantite: r1(pi2), unite: "pi²", vg3: r2((pi3 * h.foisonnement) / PI3_PAR_VG3), estimee, refs });
      lignes.push({ cle: "murs:longueur", libelle: "Murs à démolir (longueur)", quantite: r1(piLin), unite: "pi lin.", vg3: 0, estimee: demolis.some(({ m }) => m.longueur.mm === null), refs });
    }
    if (demolis.some(({ m }) => m.nature === "PORTEUR")) manques.push("Mur porteur à démolir : poutre et ingénieur à prévoir (pas dans ces quantités).");
  }

  // ── Armoires et comptoirs existants ──
  const pris = new Set<string>();
  const sontDemolies = (e: ElementSaisie) => h.armoiresExistantesADemolir || marqueADemolir(e) || (e.murRef !== null && mursDemolis.has(e.murRef));
  for (const g of GROUPES) {
    const els = f.elements.filter((e) => g.types.includes(e.type) && sontDemolies(e));
    if (!els.length) continue;
    let mm = 0, estimee = false;
    for (const e of els) {
      mm += e.largeur.mm ?? g.defautMm;
      if (e.largeur.mm === null || e.largeur.etat !== "CONFIRMEE") estimee = true;
      pris.add(e.ref);
    }
    lignes.push({ cle: `armoires:${g.cle}`, libelle: g.libelle, quantite: r1(pi(mm)), unite: "pi lin.", vg3: r2(pi(mm) * h.vg3ParPiLin[g.cle]), estimee, refs: els.map((e) => e.ref) });
  }
  const comptoirs = f.elements.filter((e) => AVEC_COMPTOIR.has(e.type) && pris.has(e.ref));
  if (comptoirs.length) {
    const mm = comptoirs.reduce((s, e) => s + (e.largeur.mm ?? GROUPES.find((g) => g.types.includes(e.type))!.defautMm), 0);
    lignes.push({ cle: "comptoirs", libelle: "Comptoirs existants", quantite: r1(pi(mm)), unite: "pi lin.", vg3: r2(pi(mm) * h.vg3ParPiLin.comptoir), estimee: comptoirs.some((e) => e.largeur.mm === null || e.largeur.etat !== "CONFIRMEE"), refs: comptoirs.map((e) => e.ref) });
  }

  // ── Éléments à l'unité : marqués « à démolir », ou posés dans un mur démoli ──
  const parType = new Map<TypeElementPiece, ElementSaisie[]>();
  for (const e of f.elements) {
    if (pris.has(e.ref) || estArmoireOuIlot(e.type)) continue;
    const dansMurDemoli = e.murRef !== null && mursDemolis.has(e.murRef);
    if (!marqueADemolir(e) && !dansMurDemoli) continue;
    // Prises, drains… dans un mur démoli : à déplacer, pas des rebuts ; comptés seulement s'ils sont marqués.
    if (POINTS.has(e.type) && !marqueADemolir(e)) {
      manques.push(`${CATALOGUE_ELEMENTS[e.type].libelle} dans un mur à démolir : à déplacer ou retirer.`);
      continue;
    }
    parType.set(e.type, [...(parType.get(e.type) ?? []), e]);
  }
  for (const [type, els] of parType) {
    const parUnite = h.vg3ParUnite[type] ?? h.vg3ParUniteDefaut;
    lignes.push({ cle: `unite:${type}`, libelle: `${CATALOGUE_ELEMENTS[type].libelle} à démolir`, quantite: els.length, unite: "unité", vg3: r2(els.length * parUnite), estimee: false, refs: els.map((e) => e.ref) });
  }

  const total = r2(lignes.reduce((s, l) => s + l.vg3, 0));
  const utile = h.capaciteConteneurVg3 * h.remplissageUtile;
  const conteneurs = total > 0 ? Math.max(1, Math.ceil(total / utile - 1e-9)) : 0;
  const hypotheses = [
    h.armoiresExistantesADemolir ? "Armoires, vanités et comptoirs existants : tous démolis (rénovation complète)." : "Armoires existantes : seulement celles marquées « à démolir ».",
    `Murs : surface d'une face, ouvertures déduites ; épaisseur ${r1(h.epaisseurCloisonMm / 25.4)} po si elle n'est pas mesurée ; foisonnement × ${h.foisonnement}.`,
    `Rebuts par pied linéaire : bas ${h.vg3ParPiLin.bas}, haut ${h.vg3ParPiLin.haut}, pleine hauteur ${h.vg3ParPiLin.pleineHauteur}, vanité ${h.vg3ParPiLin.vanite}, îlot ${h.vg3ParPiLin.ilot}, comptoir ${h.vg3ParPiLin.comptoir} vg³.`,
    `Conteneur de ${h.capaciteConteneurVg3} vg³ rempli à ${Math.round(h.remplissageUtile * 100)} %.`,
    ...(plafondSuppose ? [`Plafond pas mesuré : ${r1(h.plafondDefautMm / MM_PAR_PI)} pi supposés.`] : []),
  ];
  return { lignes, totalVg3: total, conteneurs, capaciteConteneurVg3: h.capaciteConteneurVg3, estimee: lignes.some((l) => l.estimee), hypotheses, manques: [...new Set(manques)] };
}
