/**
 * Consigne envoyée au modèle pour « Remplir à partir de photos » (cuisine). Module PUR.
 *
 * La consigne CONTIENT les murs de la fiche (numéro, direction, longueur, état) : sans eux le
 * modèle placerait les éléments sur des murs imaginaires. Deux gabarits :
 *   - la fiche a des murs  → le modèle ne propose AUCUN mur ; il peut seulement relire les
 *     longueurs du plan (« murs_lus_sur_le_plan »), comparées ensuite par NOUS, en notes ;
 *   - la fiche n'a aucun mur → le modèle peut proposer le contour lu sur le plan (« murs_proposes »).
 * Le modèle ne donne jamais d'état de mesure : tout ce qu'il renvoie est forcé « estimée ».
 */

import type { Identite } from "@/lib/organisation/identite";
import { CATALOGUE_ELEMENTS, type FicheSaisie, type TypeElementPiece } from "../types";

/** Types qu'on demande pour une cuisine (ordre du catalogue). */
export const TYPES_CUISINE = (Object.keys(CATALOGUE_ELEMENTS) as TypeElementPiece[]).filter((t) => {
  const p = CATALOGUE_ELEMENTS[t].pieces;
  return p === "toutes" || p.includes("CUISINE");
});

const ELEMENT_EXEMPLE = `    {
      "type": "ARMOIRE_BASSE",
      "mur": 2,
      "position_mm": 0,
      "largeur_mm": 610,
      "profondeur_mm": 610,
      "hauteur_mm": 870,
      "hauteur_sol_mm": null,
      "nom": null,
      "indice": "photo 1 : deux portes sous le comptoir, à gauche de l'évier"
    }`;

/** Gabarit quand la fiche A DÉJÀ des murs. */
export const GABARIT_AVEC_MURS = `{
  "murs_lus_sur_le_plan": [
    { "numero": 1, "longueur_mm": 3210 }
  ],
  "elements": [
${ELEMENT_EXEMPLE}
  ],
  "notes": ["…"]
}`;

/** Gabarit quand la fiche n'a AUCUN mur. */
export const GABARIT_SANS_MURS = `{
  "murs_proposes": [
    { "direction": "E", "longueur_mm": 3210 }
  ],
  "elements": [
${ELEMENT_EXEMPLE}
  ],
  "notes": ["…"]
}`;

const VERS: Record<string, string> = { E: "vers l'est", S: "vers le sud", O: "vers l'ouest", N: "vers le nord" };

export interface ImageDecrite {
  numero: number;
  plan: boolean;
  /** Photo : numéro du mur qu'elle montre (indiqué par Jean) ; null = vue d'ensemble / ne sait pas. */
  mur?: number | null;
}

export function construireConsigne(identite: Pick<Identite, "nom">, fiche: FicheSaisie, images: ImageDecrite[]): { systeme: string; utilisateur: string } {
  const avecMurs = fiche.murs.length > 0;
  const murs = avecMurs
    ? fiche.murs
        .map((m, i) => `  - Mur ${i + 1} : parcouru ${VERS[m.direction]} (${m.direction}), longueur ${m.longueur.mm !== null ? `${m.longueur.mm} mm (${m.longueur.etat === "CONFIRMEE" ? "mesurée sur place" : "estimée"})` : "INCONNUE"}${m.nom ? `, « ${m.nom} »` : ""}`)
        .join("\n")
    : "  (aucun mur : la fiche est vide)";
  const existants = fiche.elements.length
    ? fiche.elements.map((e) => {
        const n = e.murRef ? fiche.murs.findIndex((m) => m.ref === e.murRef) + 1 : 0;
        return `  - ${CATALOGUE_ELEMENTS[e.type].libelle}${n ? ` sur le mur ${n}` : " (non placé)"}${e.position.mm !== null ? `, à ${e.position.mm} mm du début` : ""}${e.largeur.mm !== null ? `, largeur ${e.largeur.mm} mm` : ""}`;
      }).join("\n")
    : "  (aucun)";
  const types = TYPES_CUISINE.map((t) => `${t} (${CATALOGUE_ELEMENTS[t].libelle})`).join(", ");

  const systeme = `Tu remplis la fiche de mesures d'une CUISINE pour ${identite.nom} (rénovation, Québec), à partir de photos de la pièce réelle et, s'il y en a un, d'un plan coté. Tu relèves ce qui EXISTE (armoires, appareils, fenêtres, portes…), pas un projet.

Repère de la fiche :
- Murs en boucle fermée, parcourus dans le sens HORAIRE vu de dessus, angles droits. Mur 1 = premier mur ; directions E (est), S (sud), O (ouest), N (nord), le nord étant le haut du plan.
- Le « début » d'un mur est son premier coin dans ce sens de parcours. Vu DE L'INTÉRIEUR, face au mur, le début est à GAUCHE.
- position_mm = distance le long du mur, depuis son début (à gauche, vu de l'intérieur), jusqu'au bord GAUCHE de l'élément. Toutes les mesures en millimètres entiers.
- hauteur_sol_mm = hauteur du bas de l'élément au-dessus du plancher (armoire haute, fenêtre, hotte) ; null pour ce qui est posé au sol.

Règles :
- Uniquement ces types : ${types}.
- Un élément par armoire ou caisson distinct si tu les distingues ; sinon un bloc continu, et dis-le dans « indice ».
- Une photo étiquetée « montre le mur N » a été prise FACE au mur N : son bord GAUCHE est du côté du DÉBUT du mur N, son bord droit du côté de la fin. Place sur le mur N ce qui est adossé à ce mur sur cette photo, et estime position_mm depuis le bord gauche du mur. Ce qu'on voit sur les côtés de la photo appartient aux murs voisins : à gauche le mur PRÉCÉDENT (N−1), à droite le mur SUIVANT (N+1).
- Attention aux murs voisins : le coin commun avec le mur N est la FIN du mur précédent (un élément près de ce coin a une position_mm proche de la longueur du mur précédent, moins sa largeur) et le DÉBUT du mur suivant (position_mm proche de 0).
- Ne place un élément que sur un mur qui existe dans la liste. Si tu ne sais pas sur quel mur, mets "mur": null. Si tu ne sais pas la position, mets "position_mm": null. N'invente pas : null plutôt qu'un chiffre au hasard.
- Un élément ne doit pas dépasser la longueur de son mur.
- Ne recopie pas les éléments déjà dans la fiche (liste fournie).
- « indice » : en quelques mots, sur quelle photo et ce que tu as vu.
- « notes » : ce qui est douteux, ce que les photos ne montrent pas, les contradictions entre le plan et les murs de la fiche.
${avecMurs ? "- La fiche a déjà ses murs : tu ne proposes AUCUN mur (ni ajout, ni suppression). Si le plan coté donne des longueurs de murs, recopie-les dans « murs_lus_sur_le_plan » avec les numéros de la fiche — en particulier pour les murs de longueur INCONNUE." : "- La fiche n'a aucun mur : si le plan coté permet de lire le contour, donne-le dans « murs_proposes » (sens horaire, angles droits), sinon une liste vide."}
- Réponds UNIQUEMENT par un objet JSON valide, sans texte autour, exactement de cette forme :
${avecMurs ? GABARIT_AVEC_MURS : GABARIT_SANS_MURS}`;

  const decrireMur = (n: number) => {
    const m = fiche.murs[n - 1];
    return m ? `mur ${n} (parcouru ${VERS[m.direction]}${m.longueur.mm !== null ? `, ${m.longueur.mm} mm` : ""})` : `mur ${n}`;
  };
  const listeImages = images
    .map((i) => `  - Image ${i.numero} : ${i.plan ? "PLAN COTÉ (lis-en les cotes)" : i.mur ? `photo qui montre le ${decrireMur(i.mur)} — prise face à ce mur` : "photo de la pièce (vue d'ensemble, mur non précisé)"}`)
    .join("\n");
  const utilisateur = `Murs de la fiche :
${murs}

Éléments déjà dans la fiche (ne pas les reproposer) :
${existants}

Hauteur de plafond : ${fiche.hauteurPlafond.mm !== null ? `${fiche.hauteurPlafond.mm} mm` : "inconnue"}.

Images jointes, dans l'ordre :
${listeImages}

Relève les éléments existants de la cuisine et réponds en JSON.`;

  return { systeme, utilisateur };
}
