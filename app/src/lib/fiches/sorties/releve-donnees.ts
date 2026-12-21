/**
 * PDF du relevé — préparation des données, module PUR (le rendu est dans releve-pdf.tsx).
 *
 * Tout le texte du PDF est fabriqué ici : plan coté (image fournie par l'appelant), tableau des murs avec l'état de
 * chaque mesure, ouvertures, éléments, note de confiance, constats, quantités, journal des mesures. Les élévations et
 * les photos cotées viennent d'un autre lot : elles arrivent déjà en image (PNG / JPEG) dans `elevations` et `photos`.
 *
 * Version SANS CLIENT : passer la fiche par ficheSansClient() AVANT, `client: null` et `avecPersonnes: false`. Le PDF
 * dit alors « Version sans renseignements du client ».
 *
 * Les textes évitent les symboles absents de la police Helvetica du PDF (flèches, ≈) : « ~ » marque une estimée.
 */

import { calculerForme } from "../forme";
import { calculerPlan } from "../geometrie";
import { TOLERANCE_ECART_MM } from "../moteur";
import { quantitesDepuisReleve } from "@/lib/estimate/releve";
import {
  CATALOGUE_ELEMENTS, LIBELLE_GENRE_MUR, LIBELLE_STATUT_MUR, libelleTypePiece, LIBELLE_PLAFOND,
  type ElementSaisie, type FicheSaisie, type Mesure,
} from "../types";
import { mmEnTexte, type UniteAffichage } from "../unites";
import { resumePiece } from "../dossier-resume";
import type { Quantite } from "../aval/quantites";
import { libelleCible, type LigneJournal } from "./tableur";

export interface ImagePdf { titre: string; image: Buffer; format: "png" | "jpg" }

export interface DonneesRelevePdf {
  titre: string;
  sousTitre: string;
  date: string;
  /** null = version sans renseignements du client. */
  client: { nom: string; adresse: string | null } | null;
  releve: string | null;
  dimensions: string;
  plafond: string;
  /** Note de confiance du relevé (0-100), null si la pièce n'a pas 3 murs. */
  confiance: number | null;
  constats: string[];
  murs: string[][];
  ouvertures: string[][];
  elements: string[][];
  quantites: string[][];
  journal: string[][];
  /** Plan coté (PNG), fourni par l'appelant (planPng du SVG du plan). */
  plan: Buffer | null;
  elevations: ImagePdf[];
  photos: ImagePdf[];
}

export const ENTETES = {
  murs: ["No", "Mur", "Longueur", "État", "Hauteur", "Sorte / statut"],
  ouvertures: ["Ouverture", "Mur", "Position", "Largeur", "Hauteur", "Allège"],
  elements: ["Élément", "Mur", "Position", "Largeur", "Profondeur", "Hauteur"],
  quantites: ["Quantité", "Valeur", "État"],
  journal: ["Quand", "Cible", "Mesure", "Source", "Suite"],
} as const;

const ETAT_COURT: Record<Mesure["etat"], string> = { CONFIRMEE: "confirmée", ESTIMEE: "estimée", NON_MESUREE: "non mesurée" };
const OUVERTURES = new Set(["PORTE", "FENETRE", "OUVERTURE"]);

export interface OptionsRelevePdf {
  unite: UniteAffichage;
  date: string;
  client?: { nom: string; adresse: string | null } | null;
  /** Projet ou mention sous le titre. */
  projet?: string | null;
  /** « 14 décembre 2026 par Jean » ; absent de la version sans client. */
  releve?: string | null;
  journal?: LigneJournal[];
  avecPersonnes?: boolean;
  quantites?: Quantite[];
  /** Constats venus d'ailleurs (vérifications intelligentes, lot F), ajoutés à ceux du moteur. */
  constats?: string[];
  plan?: Buffer | null;
  elevations?: ImagePdf[];
  photos?: ImagePdf[];
}

function cote(m: Mesure | undefined, unite: UniteAffichage): string {
  if (!m || m.mm === null) return "?";
  return `${m.etat === "ESTIMEE" ? "~" : ""}${mmEnTexte(m.mm, unite)}`;
}

/** Constats du moteur : mesure suspecte, écarts, équerre, aplomb, niveau, diagonale conseillée, manques. */
export function constatsDuReleve(f: FicheSaisie, unite: UniteAffichage): string[] {
  const c: string[] = [];
  const nonMesures = f.murs.filter((m) => m.longueur.mm === null).length;
  if (nonMesures) c.push(`${nonMesures} mur${nonMesures > 1 ? "s" : ""} sans longueur mesurée.`);
  if (f.hauteurPlafond.mm === null) c.push("Hauteur du plafond non mesurée.");
  const forme = f.murs.length >= 3 ? calculerForme(f) : null;
  if (forme) {
    const mo = forme.moteur;
    const nomRef = (r: (typeof mo.ecarts)[number]["ref"]) => (r.genre === "mur" ? `le mur ${r.index + 1}` : `la diagonale ${r.index + 1}`);
    if (mo.suspecte) c.push(`Mesure suspecte : ${nomRef(mo.suspecte.ref)} ne concorde pas avec les autres (écart de ${mmEnTexte(Math.abs(mo.suspecte.ecartMm), unite)}). À reprendre.`);
    else if (mo.pireEcart > TOLERANCE_ECART_MM) c.push(`Les mesures ne concordent pas tout à fait : écart le plus grand de ${mmEnTexte(Math.round(mo.pireEcart), unite)}.`);
    const horsEquerre = mo.horsEquerre.map((d, i) => ({ d, i })).filter((x) => Math.abs(x.d) >= 0.5);
    if (horsEquerre.length && mo.verifications >= 1) c.push(`Hors d'équerre : ${horsEquerre.map((x) => `coin ${x.i + 1} (${Math.round(x.d * 10) / 10} degré${Math.abs(x.d) >= 2 ? "s" : ""})`).join(", ")}.`);
    if (mo.prochaine) c.push(`Pour vérifier l'équerre : prendre la diagonale du coin ${mo.prochaine.de + 1} au coin ${mo.prochaine.a + 1}.`);
  }
  f.murs.forEach((m, i) => { if (m.aplombMm != null && Math.abs(m.aplombMm) > TOLERANCE_ECART_MM) c.push(`Mur ${i + 1} hors d'aplomb de ${mmEnTexte(Math.abs(m.aplombMm), unite)}.`); });
  if (f.plancherEcartMm != null && f.plancherEcartMm > TOLERANCE_ECART_MM) c.push(`Plancher hors niveau : ${mmEnTexte(f.plancherEcartMm, unite)} entre le point le plus haut et le plus bas.`);
  for (const m of quantitesDepuisReleve(f).manques) c.push(`Quantités incomplètes : ${m}.`);
  return [...new Set(c)];
}

export function preparerRelevePdf(f: FicheSaisie, o: OptionsRelevePdf): DonneesRelevePdf {
  const u = o.unite;
  const plan = calculerPlan(f);
  const resume = resumePiece(f, u);
  const nomMur = (ref: string | null) => { const i = ref ? f.murs.findIndex((m) => m.ref === ref) : -1; return i < 0 ? "non placé" : String(i + 1); };
  const posCalc = (e: ElementSaisie) => {
    if (e.position.mm !== null) return cote(e.position, u);
    const p = plan.elements.find((x) => x.ref === e.ref);
    return p && p.murRef && p.etatPosition !== "SCHEMATIQUE" && p.etatPosition !== "NON_MESUREE" ? `~${mmEnTexte(Math.round(p.positionMm), u)}` : "?";
  };
  const forme = f.murs.length >= 3 ? calculerForme(f) : null;
  const plafond = f.plafond && f.plafond.forme !== "PLAT"
    ? `${LIBELLE_PLAFOND[f.plafond.forme]} : de ${cote(f.plafond.bas, u)} à ${cote(f.hauteurPlafond, u)}`
    : cote(f.hauteurPlafond, u) === "?" ? "non mesurée" : cote(f.hauteurPlafond, u);
  return {
    titre: f.nom.trim() || libelleTypePiece(f.type),
    sousTitre: o.projet?.trim() || `Relevé de mesures : ${libelleTypePiece(f.type).toLowerCase()}`,
    date: o.date,
    client: o.client ?? null,
    releve: o.client === null ? null : o.releve ?? null,
    dimensions: resume.dimensions,
    plafond,
    confiance: forme ? forme.moteur.confiance : null,
    constats: [...constatsDuReleve(f, u), ...(o.constats ?? [])],
    murs: f.murs.map((m, i) => [
      String(i + 1), m.nom?.trim() || `Mur ${i + 1}`, cote(m.longueur, u), ETAT_COURT[m.longueur.etat],
      m.genre === "OUVERT" ? "" : m.hauteur && m.hauteur.mm !== null ? cote(m.hauteur, u) : "plafond",
      [m.genre && m.genre !== "PLEIN" ? LIBELLE_GENRE_MUR[m.genre] : null, m.statut && m.statut !== "EXISTANT" ? LIBELLE_STATUT_MUR[m.statut] : null, m.flecheMm ? `courbe (flèche ${mmEnTexte(Math.abs(m.flecheMm), u)})` : null].filter(Boolean).join(", "),
    ]),
    ouvertures: f.elements.filter((e) => OUVERTURES.has(e.type)).map((e) => [
      e.nom?.trim() || CATALOGUE_ELEMENTS[e.type].libelle, nomMur(e.murRef), posCalc(e), cote(e.largeur, u), cote(e.hauteur, u), e.type === "FENETRE" ? cote(e.hauteurSol, u) : "",
    ]),
    elements: f.elements.filter((e) => !OUVERTURES.has(e.type)).map((e) => [
      e.nom?.trim() || CATALOGUE_ELEMENTS[e.type].libelle, nomMur(e.murRef), e.murRef ? posCalc(e) : "libre", cote(e.largeur, u), cote(e.profondeur, u), cote(e.hauteur, u),
    ]),
    quantites: (o.quantites ?? []).map((q) => [q.libelle, `${String(q.valeur).replace(".", ",")} ${q.unite}`, q.etat === "MESUREE" ? "mesurée" : `estimée (${q.confiance} %)`]),
    journal: (o.journal ?? []).map((j) => {
      const d = typeof j.prisLe === "string" ? new Date(j.prisLe) : j.prisLe;
      const quand = Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "short", timeStyle: "short" }).format(d);
      return [quand, libelleCible(f, j.cible), j.mm === null ? (j.texteBrut ?? "illisible") : mmEnTexte(j.mm, u), `${j.source}${o.avecPersonnes !== false && j.prisPar ? `, ${j.prisPar}` : ""}`, j.suite];
    }),
    plan: o.plan ?? null,
    elevations: o.elevations ?? [],
    photos: o.photos ?? [],
  };
}
