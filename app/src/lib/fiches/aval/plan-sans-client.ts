/**
 * Plan / relevé SANS AUCUNE info du client — module PUR. Pour un sous-traitant, un fabricant ou un lien de partage.
 *
 * Principe : LISTE BLANCHE. On recopie champ par champ ce qui est une mesure ou une propriété du bâti ; tout texte libre
 * (nom de la pièce, des murs et des éléments, notes) est remplacé par un libellé neutre ou retiré. Un champ ajouté plus
 * tard à FicheSaisie ne passe donc PAS tant qu'on ne l'ajoute pas ici. Les identifiants (ids de la base) sont remplacés
 * par m1, e1, c1… Le nom, l'adresse, le téléphone et le courriel du client ne sont jamais dans une fiche, mais quelqu'un
 * peut les avoir écrits dans un nom de mur ou une note : `fuitesClient` le vérifie (garde-fou de l'envoi).
 */

import { infosClientTrouvees } from "@/lib/sous-traitants/travaux-specialites";
import { CATALOGUE_ELEMENTS, libelleTypePiece, type ControleSaisie, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";

export type InfosClient = Parameters<typeof infosClientTrouvees>[1];

const mesure = (m: Mesure): Mesure => ({ mm: m.mm === null ? null : Math.round(m.mm), etat: m.mm === null ? "NON_MESUREE" : m.etat });
const nombreOuNul = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export interface OptionsSansClient {
  /** Titre neutre (défaut : le type de pièce, ex. « Cuisine »). Vérifié par fuitesClient comme le reste. */
  titre?: string;
}

/** Copie neutre de la fiche : mesures et bâti seulement. */
export function ficheSansClient(f: FicheSaisie, o: OptionsSansClient = {}): FicheSaisie {
  const refMur = new Map(f.murs.map((m, i) => [m.ref, `m${i + 1}`]));
  const refEl = new Map(f.elements.map((e, i) => [e.ref, `e${i + 1}`]));
  const murs: MurSaisie[] = f.murs.map((m, i) => ({
    ref: `m${i + 1}`,
    direction: m.direction,
    longueur: mesure(m.longueur),
    nom: null,
    note: null,
    ...(m.cap !== undefined ? { cap: nombreOuNul(m.cap) } : {}),
    ...(m.capFixe !== undefined ? { capFixe: !!m.capFixe } : {}),
    ...(m.genre !== undefined ? { genre: m.genre } : {}),
    ...(m.statut !== undefined ? { statut: m.statut } : {}),
    ...(m.hauteur !== undefined ? { hauteur: mesure(m.hauteur) } : {}),
    ...(m.epaisseur !== undefined ? { epaisseur: mesure(m.epaisseur) } : {}),
    ...(m.nature !== undefined ? { nature: m.nature } : {}),
    ...(m.aplombMm !== undefined ? { aplombMm: nombreOuNul(m.aplombMm) } : {}),
    ...(m.flecheMm !== undefined ? { flecheMm: nombreOuNul(m.flecheMm) } : {}),
    ...(m.rampantMm !== undefined ? { rampantMm: nombreOuNul(m.rampantMm) } : {}),
  }));
  const elements: ElementSaisie[] = f.elements.map((e, i) => ({
    ref: `e${i + 1}`,
    type: e.type,
    nom: null,
    murRef: e.murRef ? refMur.get(e.murRef) ?? null : null,
    position: mesure(e.position),
    coin: e.coin ?? null,
    relation: e.relation ?? null,
    referenceRef: e.referenceRef ? refEl.get(e.referenceRef) ?? null : null,
    ...(e.x ? { x: mesure(e.x) } : {}),
    ...(e.y ? { y: mesure(e.y) } : {}),
    rotation: e.rotation ?? null,
    largeur: mesure(e.largeur),
    profondeur: mesure(e.profondeur),
    hauteur: mesure(e.hauteur),
    hauteurSol: mesure(e.hauteurSol),
    ...(e.nbMarches !== undefined ? { nbMarches: nombreOuNul(e.nbMarches) } : {}),
    ...(e.echappee ? { echappee: mesure(e.echappee) } : {}),
    note: null,
  }));
  const controles: ControleSaisie[] | undefined = f.controles?.flatMap((c, i) => {
    const de = refMur.get(c.deMurRef), a = refMur.get(c.aMurRef);
    return de && a ? [{ ref: `c${i + 1}`, deMurRef: de, aMurRef: a, longueur: mesure(c.longueur), note: null }] : [];
  });
  return {
    type: f.type,
    nom: (o.titre ?? "").trim() || libelleTypePiece(f.type),
    hauteurPlafond: mesure(f.hauteurPlafond),
    notes: null,
    murs,
    elements,
    ...(controles ? { controles } : {}),
    ...(f.plafond ? { plafond: { forme: f.plafond.forme, bas: mesure(f.plafond.bas) } } : {}),
    ...(f.plancherEcartMm !== undefined ? { plancherEcartMm: nombreOuNul(f.plancherEcartMm) } : {}),
  };
}

/** Toutes les chaînes d'une valeur (objet, tableau), pour le garde-fou. */
export function textesDe(x: unknown, out: string[] = []): string[] {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) for (const v of x) textesDe(v, out);
  else if (x && typeof x === "object" && !(x instanceof Uint8Array)) for (const v of Object.values(x)) textesDe(v, out);
  return out;
}

/** Infos du client retrouvées dans une valeur ou un texte destinés à l'extérieur (vide = OK). */
export function fuitesClient(valeur: unknown, infos: InfosClient): string[] {
  const texte = typeof valeur === "string" ? valeur : textesDe(valeur).join("\n");
  return [...new Set(infosClientTrouvees(texte, infos))];
}

/** Libellé neutre d'un élément (jamais son nom libre). */
export const libelleNeutre = (e: Pick<ElementSaisie, "type">) => CATALOGUE_ELEMENTS[e.type].libelle;
