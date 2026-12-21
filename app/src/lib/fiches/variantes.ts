/**
 * Variantes d'une fiche — module PUR (client et serveur).
 *
 * Principe : les MESURES appartiennent à la pièce. Une variante ne porte que des
 * choix de design : murs retirés, éléments de la pièce masqués, « partir de zéro »,
 * finis (et, au lot 2, ses propres éléments). La vue d'une variante est donc
 * TOUJOURS recalculée à partir de la pièce courante : corriger une mesure dans la
 * pièce la corrige pour toutes les variantes.
 */

import { ELEMENTS_DE_MUR, type ElementSaisie, type FicheSaisie } from "./types";
import { FINIS, type CategorieFini, type ChoixFinis, FINIS_DEFAUT } from "./finis";

export interface VarianteSaisie {
  id: string;
  nom: string;
  ordre: number;
  /** Page blanche : l'aménagement existant est masqué, seule l'architecture reste. */
  partirDeZero: boolean;
  finiArmoires: string | null;
  finiComptoir: string | null;
  finiPlancher: string | null;
  notes: string | null;
  /** Ids des murs de la pièce retirés dans cette variante. */
  mursRetires: string[];
  /** Ids des éléments de la PIÈCE masqués dans cette variante. */
  elementsRetires: string[];
  /** Éléments PROPRES à la variante (dimensions « proposées », jamais des mesures). */
  elements: ElementSaisie[];
}

/** Architecture : reste visible même en « partir de zéro ». */
export const estArchitecture = (e: ElementSaisie) => ELEMENTS_DE_MUR.has(e.type);

export type RaisonMasque = "retire" | "partir-de-zero";

export interface VueVariante {
  /** Saisie à dessiner : murs de la pièce + éléments de la pièce encore présents + éléments proposés. */
  saisie: FicheSaisie;
  /** Refs des éléments propres à la variante : dessinés dans le style « proposé ». */
  proposes: Set<string>;
  mursRetires: Set<string>;
  /** Éléments de la pièce masqués dans la variante, et pourquoi. */
  masques: Map<string, RaisonMasque>;
  finis: ChoixFinis;
}

/** Vue d'une variante, recalculée depuis la pièce COURANTE. */
export function vueVariante(piece: FicheSaisie, v: VarianteSaisie, elementsPropres: ElementSaisie[] = v.elements ?? []): VueVariante {
  const refsMurs = new Set(piece.murs.map((m) => m.ref));
  // Un mur supprimé dans la pièce n'a plus de marque (cascade en base) : on ignore les ids inconnus.
  const mursRetires = new Set(v.mursRetires.filter((id) => refsMurs.has(id)));
  const masques = new Map<string, RaisonMasque>();
  for (const e of piece.elements) {
    if (v.elementsRetires.includes(e.ref)) masques.set(e.ref, "retire");
    else if (v.partirDeZero && !estArchitecture(e)) masques.set(e.ref, "partir-de-zero");
  }
  const restants = piece.elements
    .filter((e) => !masques.has(e.ref))
    // Un élément placé relativement à un élément masqué perd ce lien dans la vue (il reste, position inconnue).
    .map((e) => (e.referenceRef && masques.has(e.referenceRef) ? { ...e, relation: null, referenceRef: null } : e));
  // Éléments proposés : un mur disparu de la pièce → non placé ; une référence absente
  // (élément de la pièce retiré ou masqué) → lien retiré, comme ci-dessus.
  const presents = new Set([...restants.map((e) => e.ref), ...elementsPropres.map((e) => e.ref)]);
  const propres = elementsPropres.map((e) => {
    let x = e;
    if (x.murRef && !refsMurs.has(x.murRef)) x = { ...x, murRef: null, position: { mm: null, etat: "NON_MESUREE" }, coin: null, relation: null, referenceRef: null };
    if (x.referenceRef && !presents.has(x.referenceRef)) x = { ...x, relation: null, referenceRef: null };
    return x;
  });
  return {
    saisie: { ...piece, elements: [...restants, ...propres] },
    proposes: new Set(propres.map((e) => e.ref)),
    mursRetires,
    masques,
    finis: finisDe(v),
  };
}

const valide = (cat: CategorieFini, cle: string | null): string =>
  cle && (FINIS[cat] as readonly { cle: string }[]).some((f) => f.cle === cle) ? cle : FINIS_DEFAUT[cat];

export function finisDe(v: Pick<VarianteSaisie, "finiArmoires" | "finiComptoir" | "finiPlancher">): ChoixFinis {
  return { armoires: valide("armoires", v.finiArmoires), comptoir: valide("comptoir", v.finiComptoir), plancher: valide("plancher", v.finiPlancher) };
}

export function estCleFini(cat: CategorieFini, cle: string): boolean {
  return (FINIS[cat] as readonly { cle: string }[]).some((f) => f.cle === cle);
}

export interface ImpactRetrait {
  /** Variantes où ce mur (ou cet élément) est marqué « retiré ». */
  marqueeDans: string[];
  /** Variantes dont des éléments propres deviendraient non placés (lot 2 : murs portant des éléments de variante). */
  nonPlaces: { variante: string; nombre: number }[];
}

/**
 * Ce que le retrait d'un mur ou d'un élément de la PIÈCE change dans les variantes.
 * Vide → aucune variante concernée → aucune confirmation (parcours inchangé).
 */
export function impactRetrait(
  variantes: VarianteSaisie[],
  quoi: { mur?: string; element?: string },
  elementsDeVariante: { varianteId: string; murRef: string | null; referenceRef?: string | null }[] = variantes.flatMap((v) =>
    (v.elements ?? []).map((e) => ({ varianteId: v.id, murRef: e.murRef, referenceRef: e.relation ? e.referenceRef : null })),
  ),
): ImpactRetrait {
  const marqueeDans = variantes
    .filter((v) => (quoi.mur && v.mursRetires.includes(quoi.mur)) || (quoi.element && v.elementsRetires.includes(quoi.element)))
    .map((v) => v.nom);
  // Mur retiré → les éléments proposés posés dessus deviennent non placés ;
  // élément retiré → ceux qui se plaçaient par rapport à lui perdent leur position.
  const touche = (e: { murRef: string | null; referenceRef?: string | null }) =>
    quoi.mur ? e.murRef === quoi.mur : !!quoi.element && e.referenceRef === quoi.element;
  const nonPlaces = variantes
    .map((v) => ({ variante: v.nom, nombre: elementsDeVariante.filter((e) => e.varianteId === v.id && touche(e)).length }))
    .filter((x) => x.nombre > 0);
  return { marqueeDans, nonPlaces };
}

export function messageImpact(nom: string, i: ImpactRetrait, quoi: "mur" | "element" = "mur"): string | null {
  if (!i.marqueeDans.length && !i.nonPlaces.length) return null;
  const parties: string[] = [];
  if (i.marqueeDans.length) parties.push(`est retiré dans ${listeNoms(i.marqueeDans)}`);
  for (const n of i.nonPlaces) {
    const pl = n.nombre > 1;
    parties.push(
      quoi === "mur"
        ? `porte ${n.nombre} élément${pl ? "s" : ""} de ${guillemets(n.variante)}, qui deviendr${pl ? "ont" : "a"} non placé${pl ? "s" : ""}`
        : `sert de repère à ${n.nombre} élément${pl ? "s" : ""} de ${guillemets(n.variante)}, qui deviendr${pl ? "ont" : "a"} non placé${pl ? "s" : ""}`,
    );
  }
  return `${nom} ${parties.join(" et ")}.`;
}

const guillemets = (n: string) => `« ${n} »`;
const listeNoms = (noms: string[]) =>
  noms.length === 1 ? guillemets(noms[0]) : `${noms.slice(0, -1).map(guillemets).join(", ")} et ${guillemets(noms[noms.length - 1])}`;

/** Nom par défaut d'une nouvelle variante : première lettre libre (Option A, Option B…). */
export function nomParDefaut(existants: string[]): string {
  for (const l of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!existants.includes(`Option ${l}`)) return `Option ${l}`;
  return `Option ${existants.length + 1}`;
}
