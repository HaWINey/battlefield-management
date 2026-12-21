/**
 * Dégagements d'une cuisine et d'une salle de bain (plan mesures-reekon § 7, lot F) — PUR.
 *
 * IMPORTANT : chaque repère ci-dessous est un REPÈRE USUEL DE CONCEPTION, À VALIDER (source citée en commentaire).
 * AUCUN n'est présenté comme une exigence du Code : le rapport parle de « repère », jamais de « norme » ou de
 * « conformité ». Les dégagements sont mesurés sur le plan 2D (lib/fiches/geometrie.ts) : un élément dont la
 * position n'est pas mesurée n'est pas jugé (mesure manquante).
 */

import { calculerPlan, type ElementCalcule, type MurCalcule } from "../geometrie";
import type { FicheSaisie, TypeElementPiece } from "../types";
import { enPiPo, enPo, graviteDegagement, po, type Constat, type Gravite, type MesureManquante, type ResultatVerification } from "./commun";
import { construireEspace, degagementDevant, distance, lancerRayon, normaleExterieure, pointDeTravail, segmentCoupeRectangle, type Espace } from "./espace";

// ── Repères (mm) — repère usuel, à valider ──────────────────────────────────────────────────────────
/** Allée de travail devant un îlot, une personne : 42 po (NKBA, Kitchen Planning Guidelines, recommandation 6). */
export const REPERE_PASSAGE_ILOT_MM = po(42);
/** Allée de travail où deux personnes cuisinent : 48 po (NKBA, même recommandation). Indiqué dans le texte seulement. */
export const REPERE_PASSAGE_DEUX_MM = po(48);
/** Passage de circulation minimal : 36 po (NKBA, recommandation 5). */
export const MINIMUM_PASSAGE_MM = po(36);
/** Porte d'un lave-vaisselle 24 po ouverte : environ 22 po devant la caisse (fiches de fabricants). */
export const PORTE_LAVE_VAISSELLE_MM = po(22);
/** Espace pour se tenir à côté de la porte ouverte du lave-vaisselle : 21 po (NKBA, recommandation 9). */
export const ESPACE_LAVE_VAISSELLE_MM = po(21);
/** Porte du four ouverte : environ 20 po (fiches de fabricants, cuisinière 30 po). */
export const PORTE_FOUR_MM = po(20);
/** Espace pour se tenir devant une porte d'électro ouverte (frigo, four) : 15 po (repère interne inspiré de la NKBA). */
export const ESPACE_DEVANT_ELECTRO_MM = po(15);
/** À partir de 33 po, un frigo est supposé à deux portes (portes françaises) : chaque porte = la moitié. */
export const FRIGO_DEUX_PORTES_DES_MM = po(33);
/** Axe de la toilette jusqu'au mur ou à l'obstacle de côté : 18 po conseillé, 15 po minimum (NKBA Bath Planning Guidelines, recommandation 19). */
export const REPERE_TOILETTE_COTE_MM = po(18);
export const MINIMUM_TOILETTE_COTE_MM = po(15);
/** Dégagement devant la toilette, la vanité, le bain : 30 po conseillé, 21 po minimum (NKBA Bath, recommandations 13 et 19). */
export const REPERE_DEVANT_APPAREIL_MM = po(30);
export const MINIMUM_DEVANT_APPAREIL_MM = po(21);
/** Largeur de porte : 32 po de passage libre conseillé (NKBA, recommandation 1), moins de 28 po gêne le passage des électros et vanités. */
export const REPERE_LARGEUR_PORTE_MM = po(32);
export const MINIMUM_LARGEUR_PORTE_MM = po(28);
/** Triangle de travail (évier, cuisson, frigo) : chaque côté de 4 à 9 pi, somme d'au plus 26 pi (NKBA, recommandation 4). */
export const TRIANGLE_COTE_MIN_MM = po(48);
export const TRIANGLE_COTE_MAX_MM = po(108);
export const TRIANGLE_SOMME_MAX_MM = po(26 * 12);
/** En deçà, la somme du triangle est jugée très serrée (repère interne : 12 pi). */
export const TRIANGLE_SOMME_MIN_MM = po(12 * 12);

const MENTION = "repère usuel, à valider";
/** Un côté d'îlot à moins de ceci d'un obstacle y est collé (péninsule contre un mur ou des armoires) : pas une allée. */
const COLLE_MM = 50;

export interface OptionsDegagements {
  /** Sens d'ouverture des portes (par ref), si le relevé le connaît ; absent = supposée ouvrir vers la pièce. */
  sensPortes?: Record<string, "VERS_PIECE" | "VERS_EXTERIEUR" | "COULISSANTE" | "AUCUNE">;
}

const NOM_TYPE: Partial<Record<TypeElementPiece, string>> = {
  ILOT: "l'îlot", PENINSULE: "la péninsule", LAVE_VAISSELLE: "le lave-vaisselle", REFRIGERATEUR: "le réfrigérateur", CUISINIERE: "la cuisinière",
  TOILETTE: "la toilette", VANITE: "la vanité", BAIN: "le bain", DOUCHE: "la douche", EVIER: "l'évier",
};
const nomDe = (e: ElementCalcule) => NOM_TYPE[e.type] ?? e.libelle.toLowerCase();
const article = (e: ElementCalcule) => nomDe(e).replace(/^./, (c) => c.toUpperCase());

export function verifierDegagements(fiche: FicheSaisie, options: OptionsDegagements = {}, espace: Espace = construireEspace(fiche, calculerPlan(fiche))): ResultatVerification {
  const constats: Constat[] = [];
  const manquantes: MesureManquante[] = [];
  const { plan, segments, places, schematiques } = espace;
  const murDe = (e: ElementCalcule): MurCalcule | undefined => plan.murs.find((m) => m.ref === e.murRef);
  const memeMur = (e: ElementCalcule) => new Set([`element:${e.ref}`, ...places.filter((x) => e.murRef && x.murRef === e.murRef).map((x) => `element:${x.ref}`)]);
  const types = (...t: TypeElementPiece[]) => places.filter((e) => t.includes(e.type));

  for (const e of schematiques) {
    if (["ILOT", "PENINSULE", "LAVE_VAISSELLE", "REFRIGERATEUR", "CUISINIERE", "EVIER", "TOILETTE", "VANITE", "BAIN", "DOUCHE"].includes(e.type)) {
      manquantes.push({ id: `place:${e.ref}`, domaine: "degagements", cible: `element:${e.ref}`, message: `${article(e)} : position non mesurée, ses dégagements ne peuvent pas être vérifiés.` });
    }
  }

  // ── Îlot et péninsule : chaque côté libre est une allée ────────────────────────────────────────
  for (const ilot of types("ILOT", "PENINSULE")) {
    const ignorer = new Set([`element:${ilot.ref}`]);
    const cotes: { k: number; mm: number; contre: string }[] = [];
    for (let k = 0; k < 4; k++) {
      const n = normaleExterieure(ilot.coins, k);
      const r = degagementDevant(segments, ilot.coins[k], ilot.coins[(k + 1) % 4], n, ignorer);
      if (!r || r.mm < COLLE_MM) continue;
      cotes.push({ k, mm: Math.round(r.mm), contre: r.segment.source.startsWith("mur:") ? r.segment.libelle : r.segment.libelle.toLowerCase() });
    }
    if (!cotes.length) continue;
    const pire = cotes.reduce((a, b) => (b.mm < a.mm ? b : a));
    const gravite = graviteDegagement(pire.mm, REPERE_PASSAGE_ILOT_MM, MINIMUM_PASSAGE_MM);
    constats.push({
      id: `passage-ilot:${ilot.ref}`, domaine: "degagements", gravite,
      titre: `Passage autour de ${nomDe(ilot)}`,
      phrase: gravite === "ok"
        ? `${article(ilot)} laisse au moins ${enPo(pire.mm)} de passage de chaque côté (repère : 42 po).`
        : `Le passage entre ${nomDe(ilot)} et ${pire.contre} n'est que de ${enPo(pire.mm)} (repère : 42 po, minimum 36 po).`,
      details: [
        ...cotes.map((c) => `Côté ${c.k + 1} : ${enPo(c.mm)} jusqu'à ${c.contre}.`),
        `Deux personnes qui cuisinent : 48 po conseillés (${MENTION}).`,
      ],
      cible: `element:${ilot.ref}`, valeurMm: pire.mm, lignes: [],
    });
  }

  // ── Portes d'électros ouvertes ──────────────────────────────────────────────────────────────────
  for (const e of types("LAVE_VAISSELLE", "REFRIGERATEUR", "CUISINIERE")) {
    const mur = murDe(e);
    if (!mur) continue;
    const r = degagementDevant(segments, e.coins[3], e.coins[2], mur.normale, memeMur(e));
    if (!r) continue;
    const porte = e.type === "LAVE_VAISSELLE" ? PORTE_LAVE_VAISSELLE_MM : e.type === "CUISINIERE" ? PORTE_FOUR_MM : e.largeurMm >= FRIGO_DEUX_PORTES_DES_MM ? Math.round(e.largeurMm / 2) : e.largeurMm;
    const pied = e.type === "LAVE_VAISSELLE" ? ESPACE_LAVE_VAISSELLE_MM : ESPACE_DEVANT_ELECTRO_MM;
    const mm = Math.round(r.mm);
    const gravite: Gravite = mm >= porte + pied ? "ok" : mm >= porte ? "surveiller" : "corriger";
    const quoi = e.type === "LAVE_VAISSELLE" ? "la porte du lave-vaisselle ouverte" : e.type === "CUISINIERE" ? "la porte du four ouverte" : "la porte du réfrigérateur ouverte";
    constats.push({
      id: `porte-electro:${e.ref}`, domaine: "degagements", gravite,
      titre: `${article(e)} : porte ouverte`,
      phrase: gravite === "corriger"
        ? `${quoi.replace(/^./, (c) => c.toUpperCase())} (environ ${enPo(porte)}) frappe ${r.segment.libelle.toLowerCase()}, à ${enPo(mm)} devant.`
        : gravite === "surveiller"
          ? `${quoi.replace(/^./, (c) => c.toUpperCase())} passe, mais il ne reste que ${enPo(mm - porte)} pour se tenir devant (repère : ${enPo(pied)}).`
          : `${quoi.replace(/^./, (c) => c.toUpperCase())} laisse ${enPo(mm - porte)} pour se tenir devant.`,
      details: [`Espace libre devant : ${enPo(mm)} jusqu'à ${r.segment.libelle.toLowerCase()}.`, `Porte supposée de ${enPo(porte)} (${MENTION}, selon le modèle).`],
      cible: `element:${e.ref}`, valeurMm: mm - porte, lignes: [],
    });
  }

  // ── Portes de la pièce : largeur et débattement ─────────────────────────────────────────────────
  for (const p of types("PORTE")) {
    const mur = murDe(p);
    const largeur = Math.round(p.largeurMm);
    const etatLargeur = p.etatLargeur;
    if (etatLargeur !== "SCHEMATIQUE") {
      const g = graviteDegagement(largeur, REPERE_LARGEUR_PORTE_MM, MINIMUM_LARGEUR_PORTE_MM);
      constats.push({
        id: `largeur-porte:${p.ref}`, domaine: "degagements", gravite: g,
        titre: `Largeur de ${p.libelle.toLowerCase()}`,
        phrase: g === "ok" ? `${p.libelle} : ${enPo(largeur)} de large, assez pour les électros et les meubles.` : `${p.libelle} ne fait que ${enPo(largeur)} de large (repère : 32 po) : vérifiez que les électros et la vanité passent.`,
        details: [`Repère : 32 po de passage, moins de 28 po gêne beaucoup (${MENTION}). L'outil « Est-ce que ça rentre ? » vérifie un objet précis.`],
        cible: `element:${p.ref}`, valeurMm: largeur - REPERE_LARGEUR_PORTE_MM, lignes: [],
      });
    }
    const sens = options.sensPortes?.[p.ref] ?? "VERS_PIECE";
    if (!mur || sens !== "VERS_PIECE") continue;
    // Zone balayée par le battant (carré largeur × largeur devant la porte) : prudent, le côté des pentures n'est pas relevé.
    const a = p.coins[0], b = p.coins[1];
    const zone = [a, b, [b[0] + mur.normale[0] * largeur, b[1] + mur.normale[1] * largeur], [a[0] + mur.normale[0] * largeur, a[1] + mur.normale[1] * largeur]] as [number, number][];
    const genants = places.filter((x) => x.ref !== p.ref && !x.deMur && !x.enHauteur && x.coins.some((c, k) => segmentCoupeRectangle(c, x.coins[(k + 1) % 4], zone)));
    if (genants.length) {
      constats.push({
        id: `debattement:${p.ref}`, domaine: "degagements", gravite: "surveiller",
        titre: `Débattement de ${p.libelle.toLowerCase()}`,
        phrase: `Si ${p.libelle.toLowerCase()} ouvre vers la pièce, son battant peut frapper ${genants.map((g) => g.libelle.toLowerCase()).join(", ")}.`,
        details: ["Le sens d'ouverture et le côté des pentures ne sont pas relevés : la zone vérifiée est le carré devant la porte."],
        cible: `element:${p.ref}`, lignes: [],
      });
    }
  }

  // ── Toilette : axe aux côtés, dégagement devant ─────────────────────────────────────────────────
  for (const t of types("TOILETTE")) {
    const mur = murDe(t);
    if (!mur) continue;
    const centre: [number, number] = [(t.coins[0][0] + t.coins[2][0]) / 2, (t.coins[0][1] + t.coins[2][1]) / 2];
    const ignorer = new Set([`element:${t.ref}`]);
    const gauche = lancerRayon(segments, centre, [-mur.sens[0], -mur.sens[1]], ignorer);
    const droite = lancerRayon(segments, centre, mur.sens, ignorer);
    const cotes = [gauche, droite].filter((x): x is NonNullable<typeof x> => !!x).map((x) => ({ mm: Math.round(x.mm), contre: x.segment.libelle }));
    if (cotes.length) {
      const pire = cotes.reduce((a, b) => (b.mm < a.mm ? b : a));
      const g = graviteDegagement(pire.mm, REPERE_TOILETTE_COTE_MM, MINIMUM_TOILETTE_COTE_MM);
      constats.push({
        id: `toilette-cote:${t.ref}`, domaine: "degagements", gravite: g,
        titre: "Toilette : distance de l'axe aux côtés",
        phrase: g === "ok" ? `L'axe de la toilette est à ${enPo(pire.mm)} ou plus de chaque côté (repère : 18 po).` : `L'axe de la toilette n'est qu'à ${enPo(pire.mm)} de ${pire.contre.toLowerCase()} (repère : 18 po, minimum 15 po).`,
        details: [...cotes.map((c) => `${enPo(c.mm)} jusqu'à ${c.contre.toLowerCase()}.`), `Mesure prise depuis le centre de la toilette dessinée (${MENTION}).`],
        cible: `element:${t.ref}`, valeurMm: pire.mm, lignes: [],
      });
    }
  }

  // ── Devant les appareils de salle de bain (toilette, vanité, bain, douche) ─────────────────────
  for (const e of types("TOILETTE", "VANITE", "BAIN", "DOUCHE")) {
    const mur = murDe(e);
    if (!mur) continue;
    const r = degagementDevant(segments, e.coins[3], e.coins[2], mur.normale, memeMur(e), 3);
    if (!r) continue;
    const mm = Math.round(r.mm);
    const g = graviteDegagement(mm, REPERE_DEVANT_APPAREIL_MM, MINIMUM_DEVANT_APPAREIL_MM);
    constats.push({
      id: `devant:${e.ref}`, domaine: "degagements", gravite: g,
      titre: `Dégagement devant ${nomDe(e)}`,
      phrase: g === "ok" ? `${article(e)} a ${enPo(mm)} de dégagement devant (repère : 30 po).` : `Devant ${nomDe(e)}, il ne reste que ${enPo(mm)} jusqu'à ${r.segment.libelle.toLowerCase()} (repère : 30 po, minimum 21 po).`,
      details: [MENTION.replace(/^./, (c) => c.toUpperCase()) + "."],
      cible: `element:${e.ref}`, valeurMm: mm, lignes: [],
    });
  }

  // ── Triangle de travail ─────────────────────────────────────────────────────────────────────────
  if (fiche.type === "CUISINE") {
    const evier = types("EVIER")[0], cuisson = types("CUISINIERE")[0], frigo = types("REFRIGERATEUR")[0];
    const absents: string[] = [];
    if (!evier) absents.push("l'évier");
    if (!cuisson) absents.push("la cuisinière");
    if (!frigo) absents.push("le réfrigérateur");
    if (absents.length) {
      manquantes.push({ id: "triangle", domaine: "degagements", cible: "piece", message: `${absents.join(", ")} : pas encore au plan, triangle de travail impossible.`.replace(/^./, (c) => c.toUpperCase()) });
    } else {
      const P = { evier: pointDeTravail(evier), cuisson: pointDeTravail(cuisson), frigo: pointDeTravail(frigo) };
      const cotes = [
        { nom: "évier – cuisinière", mm: Math.round(distance(P.evier, P.cuisson)), a: P.evier, b: P.cuisson },
        { nom: "cuisinière – frigo", mm: Math.round(distance(P.cuisson, P.frigo)), a: P.cuisson, b: P.frigo },
        { nom: "frigo – évier", mm: Math.round(distance(P.frigo, P.evier)), a: P.frigo, b: P.evier },
      ];
      const somme = cotes.reduce((s, c) => s + c.mm, 0);
      const horsRepere = cotes.filter((c) => c.mm < TRIANGLE_COTE_MIN_MM || c.mm > TRIANGLE_COTE_MAX_MM);
      const ilots = types("ILOT", "PENINSULE");
      const coupes = cotes.filter((c) => ilots.some((i) => segmentCoupeRectangle(c.a, c.b, i.coins)));
      const sommeHors = somme > TRIANGLE_SOMME_MAX_MM || somme < TRIANGLE_SOMME_MIN_MM;
      const gravite: Gravite = horsRepere.length || sommeHors || coupes.length ? "surveiller" : "ok";
      const problemes = [
        ...horsRepere.map((c) => `côté ${c.nom} de ${enPiPo(c.mm)} (${c.mm < TRIANGLE_COTE_MIN_MM ? "moins de 4 pi" : "plus de 9 pi"})`),
        ...(sommeHors ? [`total de ${enPiPo(somme)} (${somme > TRIANGLE_SOMME_MAX_MM ? "plus de 26 pi" : "moins de 12 pi"})`] : []),
        ...coupes.map((c) => `l'îlot coupe le côté ${c.nom}`),
      ];
      constats.push({
        id: "triangle", domaine: "degagements", gravite,
        titre: "Triangle de travail",
        phrase: gravite === "ok" ? `Triangle de travail équilibré : ${enPiPo(somme)} au total.` : `Triangle de travail à revoir : ${problemes.join(" ; ")}.`,
        details: [...cotes.map((c) => `${c.nom} : ${enPiPo(c.mm)}.`), `Repères : chaque côté de 4 à 9 pi, total d'au plus 26 pi (${MENTION}).`],
        cible: "piece", valeurMm: somme, lignes: [],
      });
    }
  }

  return { constats, manquantes };
}
