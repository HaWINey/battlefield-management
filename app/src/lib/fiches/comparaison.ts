/**
 * Comparer — module PUR (client et serveur). Lecture seule : rien ici n'écrit.
 *
 * Une colonne = la pièce existante OU une variante, toujours recalculée depuis la pièce
 * COURANTE (vueVariante). Le résumé liste, critère par critère, ce que chaque colonne
 * contient et signale les critères qui diffèrent.
 */

import { CATALOGUE_ELEMENTS, type ElementSaisie, type FicheSaisie } from "./types";
import { FINIS, LIBELLE_CATEGORIE_FINI, type CategorieFini, type Fini } from "./finis";
import { mmEnTexte, type UniteAffichage } from "./unites";
import { finisDe, vueVariante, type RaisonMasque, type VarianteSaisie } from "./variantes";

/** Clé de la colonne « pièce existante » (une variante a pour clé son id). */
export const CLE_PIECE = "piece";

export interface ColonneComparee {
  cle: string;
  titre: string;
  /** null = la pièce existante (pas de variante). */
  variante: VarianteSaisie | null;
  saisie: FicheSaisie;
  mursRetires: Set<string>;
  proposes: Set<string>;
  masques: Map<string, RaisonMasque>;
}

export function colonne(piece: FicheSaisie, v: VarianteSaisie | null, elements: ElementSaisie[] = v?.elements ?? []): ColonneComparee {
  if (!v) {
    return { cle: CLE_PIECE, titre: "Pièce — existant", variante: null, saisie: piece, mursRetires: new Set(), proposes: new Set(), masques: new Map() };
  }
  const vue = vueVariante(piece, v, elements);
  return { cle: v.id, titre: v.nom, variante: v, saisie: vue.saisie, mursRetires: vue.mursRetires, proposes: vue.proposes, masques: vue.masques };
}

/**
 * Colonnes par défaut : 2 variantes ou plus → les deux premières ; une seule → la pièce
 * existante face à elle (avant / après) ; aucune → la pièce seule.
 */
export function colonnesParDefaut(variantes: Pick<VarianteSaisie, "id">[]): [string, string | null] {
  if (variantes.length >= 2) return [variantes[0].id, variantes[1].id];
  if (variantes.length === 1) return [CLE_PIECE, variantes[0].id];
  return [CLE_PIECE, null];
}

/** Clé demandée dans l'adresse → clé valide (inconnue → défaut). */
export function cleValide(demande: string | null | undefined, variantes: Pick<VarianteSaisie, "id">[], defaut: string | null): string | null {
  if (demande === CLE_PIECE) return CLE_PIECE;
  if (demande && variantes.some((v) => v.id === demande)) return demande;
  return defaut;
}

export interface LigneResume {
  critere: string;
  gauche: string[];
  droite: string[];
  /** Vrai si les deux colonnes diffèrent sur ce critère. */
  different: boolean;
}

const nomElement = (e: ElementSaisie) => e.nom?.trim() || CATALOGUE_ELEMENTS[e.type].libelle;

function libelleFini(cat: CategorieFini, cle: string): string {
  return (FINIS[cat] as readonly Fini[]).find((f) => f.cle === cle)?.libelle ?? cle;
}

/** Contenu d'une colonne, critère par critère (listes triées pour une comparaison stable). */
function contenu(piece: FicheSaisie, c: ColonneComparee, unite: UniteAffichage): Record<string, string[]> {
  const nomMur = (ref: string) => {
    const i = piece.murs.findIndex((m) => m.ref === ref);
    return piece.murs[i]?.nom?.trim() ? `Mur ${i + 1} — ${piece.murs[i].nom!.trim()}` : `Mur ${i + 1}`;
  };
  const ajoutes = c.saisie.elements
    .filter((e) => c.proposes.has(e.ref))
    .map((e) => (e.largeur.mm !== null ? `${nomElement(e)} — ${mmEnTexte(e.largeur.mm, unite)}` : nomElement(e)));
  const masques = piece.elements
    .filter((e) => c.masques.has(e.ref))
    .map((e) => `${nomElement(e)}${c.masques.get(e.ref) === "partir-de-zero" ? " (partir de zéro)" : ""}`);
  const r: Record<string, string[]> = {
    "Murs retirés": piece.murs.filter((m) => c.mursRetires.has(m.ref)).map((m) => nomMur(m.ref)),
    "Éléments ajoutés (proposés)": ajoutes.sort((a, b) => a.localeCompare(b, "fr")),
    "Éléments existants masqués": masques.sort((a, b) => a.localeCompare(b, "fr")),
  };
  const finis = c.variante ? finisDe(c.variante) : null;
  for (const cat of Object.keys(FINIS) as CategorieFini[]) {
    r[`Fini — ${LIBELLE_CATEGORIE_FINI[cat].toLowerCase()}`] = finis ? [libelleFini(cat, finis[cat])] : ["existant"];
  }
  return r;
}

/** Résumé des différences entre deux colonnes (droite absente → seulement la gauche). */
export function resumeDifferences(piece: FicheSaisie, g: ColonneComparee, d: ColonneComparee | null, unite: UniteAffichage): LigneResume[] {
  const cg = contenu(piece, g, unite);
  const cd = d ? contenu(piece, d, unite) : null;
  return Object.keys(cg).map((critere) => {
    const gauche = cg[critere];
    const droite = cd ? cd[critere] : [];
    return { critere, gauche, droite, different: !!cd && gauche.join("\n") !== droite.join("\n") };
  });
}
