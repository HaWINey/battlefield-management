/**
 * Planche de matériaux → estimation et soumission (lot 3 du parcours matériaux) — code PUR.
 *  - `appliquerMateriaux` : place les matériaux du catalogue choisis sur la planche dans les paramètres « materiau » des
 *    lignes de l'estimation (même catégorie ; plusieurs candidats → le mot de l'élément dans le paramètre départage ;
 *    sinon rien n'est deviné : signalé « à relier »).
 *  - `choixPourSoumission` : section « Vos choix de matériaux » du PDF et du Word (noms en mots, jamais de quantité ni de prix).
 */
import type { Parametre } from "@/lib/estimate/types";
import { libelleTypePiece } from "@/lib/fiches/types";
import { elementsDePiece, normaliserElements, type ElementPlanche } from "./elements";

export interface PlancheSource { id: string; nom: string; piece: string; style: string | null; elements: unknown }
export interface LigneSource { id: string; assemblyCode: string; nomAssemblage: string; mesures: Record<string, number | string | boolean>; gammeOption: string | null }

export interface ResultatApplication {
  /** Lignes dont les mesures changent (mesures complètes). */
  maj: { ligneId: string; mesures: Record<string, number | string | boolean> }[];
  /** « Comptoir → Comptoir de quartz (ligne Comptoir) » */
  appliques: string[];
  /** Éléments décrits sans matériau du catalogue, ou dont le matériau n'a trouvé aucune ligne : à chiffrer à la main. */
  aRelier: string[];
}

const mots = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((m) => m.length >= 4);
const libelleCourt = (piece: string, cle: string) => (elementsDePiece(piece).find((d) => d.cle === cle)?.libelle ?? cle).replace(/\s*\(.*\)\s*$/, "");

/** Mots des clés d'éléments de toutes les pièces (« dosseret », « plancher », « murs », « douche »…). */
const MOTS_ELEMENTS = new Set(
  ["CUISINE", "SALLE_DE_BAIN", "SOUS_SOL", "SALON", "SALLE_DE_LAVAGE"].flatMap((p) => elementsDePiece(p).flatMap((d) => mots(d.cle))),
);

type Candidat = ElementPlanche & { piece: string; categorie: string; libelle: string };

export function appliquerMateriaux(p: {
  planches: PlancheSource[];
  lignes: LigneSource[];
  parametres: Record<string, Parametre[]>;
  /** code → { nom, categorie } des matériaux du catalogue. */
  materiaux: Record<string, { nom: string; categorie: string }>;
}): ResultatApplication {
  const candidats: Candidat[] = [];
  const aRelier: string[] = [];
  for (const pl of p.planches) {
    for (const e of normaliserElements(pl.piece, pl.elements)) {
      const libelle = libelleCourt(pl.piece, e.cle);
      const m = e.materialCode ? p.materiaux[e.materialCode] : undefined;
      if (m) candidats.push({ ...e, piece: pl.piece, categorie: m.categorie, libelle });
      else if (e.description) aRelier.push(`${libelle} : ${e.description}`);
    }
  }
  const places = new Set<Candidat>();
  const appliques: string[] = [];
  const maj: ResultatApplication["maj"] = [];
  for (const l of p.lignes) {
    // Les gammes Économique / Haut de gamme gardent leurs propres matériaux.
    if (l.gammeOption && l.gammeOption !== "STANDARD") continue;
    const mesures = { ...l.mesures };
    let change = false;
    for (const param of p.parametres[l.assemblyCode] ?? []) {
      if (param.type !== "materiau" || !param.categorie) continue;
      const memes = candidats.filter((c) => c.categorie === param.categorie);
      let choisi: Candidat | undefined;
      const cible = new Set(mots(`${param.cle} ${param.libelle ?? ""} ${l.nomAssemblage}`));
      // Mots d'éléments nommés par la recette (« plancher », « douche », « dosseret »…) : s'il y en a, le candidat doit en être un.
      const nommes = [...cible].filter((m) => MOTS_ELEMENTS.has(m));
      const compatible = (c: Candidat) => !nommes.length || mots(c.cle).some((m) => nommes.includes(m));
      if (memes.length === 1) choisi = compatible(memes[0]) ? memes[0] : undefined;
      else if (memes.length > 1) {
        // La CLÉ de l'élément (« dosseret », « plancher », « murs_douche ») départage ; son libellé dit souvent la catégorie (« céramique »).
        const scores = memes.map((c) => ({ c, s: mots(c.cle).filter((m) => cible.has(m)).length }));
        const max = Math.max(...scores.map((x) => x.s));
        const meilleurs = scores.filter((x) => x.s === max);
        if (max > 0 && meilleurs.length === 1) choisi = meilleurs[0].c;
      }
      if (!choisi || !choisi.materialCode) continue;
      places.add(choisi);
      if (mesures[param.cle] !== choisi.materialCode) {
        mesures[param.cle] = choisi.materialCode;
        change = true;
      }
      appliques.push(`${choisi.libelle} → ${p.materiaux[choisi.materialCode]?.nom ?? choisi.materialCode} (${l.nomAssemblage})`);
    }
    if (change) maj.push({ ligneId: l.id, mesures });
  }
  for (const c of candidats) if (!places.has(c)) aRelier.push(`${c.libelle} : ${p.materiaux[c.materialCode!]?.nom ?? c.description} (aucune ligne de l'estimation n'utilise ce type de matériau)`);
  return { maj, appliques, aRelier };
}

export interface GroupeChoix { titre: string; lignes: { libelle: string; description: string }[] }

/** « Vos choix de matériaux » : un groupe par planche (pièce et style), éléments décrits seulement. */
export function choixPourSoumission(planches: PlancheSource[]): GroupeChoix[] {
  return planches
    .map((pl) => ({
      titre: [pl.nom && pl.nom !== libelleTypePiece(pl.piece) ? pl.nom : libelleTypePiece(pl.piece), pl.style && `style ${pl.style}`].filter(Boolean).join(" — "),
      lignes: normaliserElements(pl.piece, pl.elements).filter((e) => e.description).map((e) => ({ libelle: libelleCourt(pl.piece, e.cle), description: e.description })),
    }))
    .filter((g) => g.lignes.length > 0);
}
