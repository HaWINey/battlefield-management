/**
 * Contrôle à l'installation — module PUR. Plan mesures-reekon, § 10 : « on remesure, le CRM compare au plan signé ».
 *
 * Le jour de la pose, on reprend des mesures (au ruban ou à la main) et on les compare au relevé de RÉFÉRENCE :
 * la copie figée du relevé au moment où il a été marqué terminé (FichePiece.releveFige), sinon la fiche courante.
 * Pour chaque mesure reprise : écart, tolérance, verdict ; puis un résumé « conforme » ou « à ajuster ».
 *
 * Ce qui existait : `comparaison.ts` compare deux AMÉNAGEMENTS (pièce / variantes, sans chiffres) et `ControlePiece`
 * garde les DIAGONALES du relevé (servent ici de référence quand on reprend une diagonale). Aucun des deux ne comparait
 * des mesures reprises sur place : c'est ce module.
 *
 * Cibles (même écriture que le journal des mesures, MesurePrise.cible) :
 *   « mur:<ref> » longueur du mur · « hauteur:<ref> » hauteur du mur · « plafond » hauteur du plafond ·
 *   « element:<ref>:<champ> » (largeur, hauteur, position, profondeur, hauteurSol) ·
 *   « diagonale:<refMurA>:<refMurB> » distance entre les DÉBUTS de deux murs (mesurée au relevé, sinon calculée).
 */

import { calculerPlan } from "../geometrie";
import { TOLERANCE_ECART_MM } from "../moteur";
import { CATALOGUE_ELEMENTS, hauteurDuMur, type FicheSaisie, type Mesure } from "../types";

export const CHAMPS_ELEMENT = ["largeur", "hauteur", "position", "profondeur", "hauteurSol"] as const;
export type ChampElement = (typeof CHAMPS_ELEMENT)[number];
export type GenreCible = "mur" | "hauteur" | "plafond" | "element" | "diagonale";
export type Verdict = "CONFORME" | "A_AJUSTER" | "NON_COMPARABLE";
export type EtatReference = "CONFIRMEE" | "ESTIMEE" | "CALCULEE" | "NON_MESUREE";

export interface MesureControle {
  cible: string;
  mm: number;
}

export interface OptionsControle {
  /** Tolérance générale (mm). Défaut : 6 mm (TOLERANCE_ECART_MM du moteur). */
  toleranceMm?: number;
  /** Tolérance par sorte de cible (remplace la générale). */
  tolerances?: Partial<Record<GenreCible, number>>;
}

export interface LigneControle {
  cible: string;
  genre: GenreCible;
  libelle: string;
  referenceMm: number | null;
  referenceEtat: EtatReference;
  /** Moyenne des prises reprises (mm entiers). */
  mesureMm: number;
  prises: number;
  /** Mesure − référence (positif = plus long sur place) ; null sans référence. */
  ecartMm: number | null;
  toleranceMm: number;
  verdict: Verdict;
}

export interface ResultatControle {
  lignes: LigneControle[];
  /** Cibles reprises inconnues dans la référence (mur supprimé, faute de frappe). */
  inconnues: string[];
  /** Mesures confirmées de la référence qui n'ont pas été reprises (murs et largeurs d'éléments). */
  nonReprises: { cible: string; libelle: string }[];
  conformes: number;
  aAjuster: number;
  nonComparables: number;
  pireEcartMm: number;
  verdict: "CONFORME" | "A_AJUSTER" | "INCOMPLET";
  resume: string;
}

const CIBLE = /^(mur|hauteur):([\w-]{1,60})$|^plafond$|^element:([\w-]{1,60}):(largeur|hauteur|position|profondeur|hauteurSol)$|^diagonale:([\w-]{1,60}):([\w-]{1,60})$/;
const LIBELLE_CHAMP: Record<ChampElement, string> = { largeur: "largeur", hauteur: "hauteur", position: "position", profondeur: "profondeur", hauteurSol: "hauteur du sol" };

export const cibleValide = (c: string) => CIBLE.test(c);

const texteMm = (mm: number) => `${mm > 0 ? "+" : ""}${mm} mm`;

export function controlerInstallation(reference: FicheSaisie, mesures: MesureControle[], o: OptionsControle = {}): ResultatControle {
  const tolBase = Math.max(0, o.toleranceMm ?? TOLERANCE_ECART_MM);
  const tol = (g: GenreCible) => Math.max(0, o.tolerances?.[g] ?? tolBase);
  const nomMur = (ref: string) => {
    const i = reference.murs.findIndex((m) => m.ref === ref);
    return i < 0 ? null : `Mur ${i + 1}${reference.murs[i].nom?.trim() ? ` (${reference.murs[i].nom!.trim()})` : ""}`;
  };
  const nomElement = (ref: string) => {
    const e = reference.elements.find((x) => x.ref === ref);
    return e ? e.nom?.trim() || CATALOGUE_ELEMENTS[e.type].libelle : null;
  };
  let planCache: ReturnType<typeof calculerPlan> | null = null;
  const plan = () => (planCache ??= calculerPlan(reference));

  // Prises regroupées par cible (moyenne : deux prises du même mur valent mieux qu'une).
  const parCible = new Map<string, number[]>();
  const inconnues: string[] = [];
  for (const m of mesures) {
    const c = String(m.cible ?? "").trim();
    const mm = Number(m.mm);
    if (!cibleValide(c) || !Number.isFinite(mm) || mm < 0) { inconnues.push(c || "(vide)"); continue; }
    parCible.set(c, [...(parCible.get(c) ?? []), Math.round(mm)]);
  }

  const lignes: LigneControle[] = [];
  for (const [cible, prises] of parCible) {
    const mesureMm = Math.round(prises.reduce((s, x) => s + x, 0) / prises.length);
    let genre: GenreCible;
    let libelle: string | null;
    let ref: Mesure | null = null;
    let calculee: number | null = null;
    const [type, a, b] = cible.split(":");
    if (type === "mur" || type === "hauteur") {
      genre = type;
      const mur = reference.murs.find((m) => m.ref === a);
      libelle = mur ? `${nomMur(a)}${type === "hauteur" ? " : hauteur" : " : longueur"}` : null;
      if (mur) {
        if (type === "mur") ref = mur.longueur;
        else if (mur.hauteur && mur.hauteur.mm !== null) ref = mur.hauteur;
        else if (mur.genre === "OUVERT") ref = null;
        else if (mur.genre === "DEMI" || mur.genre === "NAIN") calculee = reference.hauteurPlafond.mm !== null ? hauteurDuMur(mur, reference.hauteurPlafond.mm) : null;
        else ref = reference.hauteurPlafond;
      }
    } else if (type === "plafond") {
      genre = "plafond";
      libelle = "Hauteur du plafond";
      ref = reference.hauteurPlafond;
    } else if (type === "element") {
      genre = "element";
      const e = reference.elements.find((x) => x.ref === a);
      libelle = e ? `${nomElement(a)} : ${LIBELLE_CHAMP[b as ChampElement]}` : null;
      if (e) ref = e[b as ChampElement] ?? null;
      // Position déduite (coin, « à gauche de… ») : celle du plan calculé.
      if (e && b === "position" && (!ref || ref.mm === null)) {
        const pe = plan().elements.find((x) => x.ref === a);
        if (pe && pe.etatPosition !== "SCHEMATIQUE" && pe.etatPosition !== "NON_MESUREE") { ref = null; calculee = Math.round(pe.positionMm); }
      }
    } else {
      genre = "diagonale";
      const ia = reference.murs.findIndex((m) => m.ref === a), ib = reference.murs.findIndex((m) => m.ref === b);
      libelle = ia >= 0 && ib >= 0 && ia !== ib ? `Diagonale coin ${ia + 1} à coin ${ib + 1}` : null;
      if (libelle) {
        const d = (reference.controles ?? []).find((c) => (c.deMurRef === a && c.aMurRef === b) || (c.deMurRef === b && c.aMurRef === a));
        if (d && d.longueur.mm !== null) ref = d.longueur;
        else if (reference.murs.every((m) => m.longueur.mm !== null)) {
          const p = plan();
          const pa = p.murs[ia].debut, pb = p.murs[ib].debut;
          calculee = Math.round(Math.hypot(pb[0] - pa[0], pb[1] - pa[1]));
        }
      }
    }
    if (!libelle) { inconnues.push(cible); continue; }
    const referenceMm = ref && ref.mm !== null ? ref.mm : calculee;
    const referenceEtat: EtatReference = ref && ref.mm !== null ? (ref.etat === "CONFIRMEE" ? "CONFIRMEE" : "ESTIMEE") : calculee !== null ? "CALCULEE" : "NON_MESUREE";
    const t = tol(genre);
    const ecartMm = referenceMm === null ? null : mesureMm - referenceMm;
    const verdict: Verdict = ecartMm === null ? "NON_COMPARABLE" : Math.abs(ecartMm) <= t ? "CONFORME" : "A_AJUSTER";
    lignes.push({ cible, genre, libelle, referenceMm, referenceEtat, mesureMm, prises: prises.length, ecartMm, toleranceMm: t, verdict });
  }
  // Ordre : à ajuster d'abord (pire écart en tête), puis conformes, puis non comparables.
  const rang: Record<Verdict, number> = { A_AJUSTER: 0, CONFORME: 1, NON_COMPARABLE: 2 };
  lignes.sort((x, y) => rang[x.verdict] - rang[y.verdict] || Math.abs(y.ecartMm ?? 0) - Math.abs(x.ecartMm ?? 0));

  const reprises = new Set(lignes.map((l) => l.cible));
  const nonReprises = [
    ...reference.murs.filter((m) => m.longueur.mm !== null && m.longueur.etat === "CONFIRMEE" && !reprises.has(`mur:${m.ref}`)).map((m) => ({ cible: `mur:${m.ref}`, libelle: `${nomMur(m.ref)} : longueur` })),
    ...reference.elements.filter((e) => e.largeur.mm !== null && !reprises.has(`element:${e.ref}:largeur`)).map((e) => ({ cible: `element:${e.ref}:largeur`, libelle: `${nomElement(e.ref)} : largeur` })),
  ];

  const conformes = lignes.filter((l) => l.verdict === "CONFORME").length;
  const aAjuster = lignes.filter((l) => l.verdict === "A_AJUSTER").length;
  const nonComparables = lignes.length - conformes - aAjuster;
  const pireEcartMm = lignes.reduce((s, l) => Math.max(s, Math.abs(l.ecartMm ?? 0)), 0);
  const verdict: ResultatControle["verdict"] = aAjuster ? "A_AJUSTER" : conformes ? "CONFORME" : "INCOMPLET";
  const resume = verdict === "A_AJUSTER"
    ? `À ajuster : ${aAjuster} mesure${aAjuster > 1 ? "s" : ""} hors tolérance (${lignes.filter((l) => l.verdict === "A_AJUSTER").slice(0, 3).map((l) => `${l.libelle} ${texteMm(l.ecartMm!)}`).join(" ; ")}${aAjuster > 3 ? " ; …" : ""}).`
    : verdict === "CONFORME"
      ? `Conforme : ${conformes} mesure${conformes > 1 ? "s" : ""} dans la tolérance (écart le plus grand ${pireEcartMm} mm).`
      : "Incomplet : aucune mesure reprise ne se compare au relevé de référence.";
  return { lignes, inconnues, nonReprises, conformes, aAjuster, nonComparables, pireEcartMm, verdict, resume };
}
