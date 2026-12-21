/**
 * Hors d'équerre, hors d'aplomb, hors niveau, ventre de mur (plan mesures-reekon § 7, lot F) — PUR.
 *
 * Chaque constat a une gravité selon des SEUILS NOMMÉS (ci-dessous, modifiables par l'appelant), une phrase claire
 * et des lignes PROPOSÉES pour l'estimation (cales, fileurs, autonivelant, chantournage, main-d'œuvre), sans prix.
 *
 * Seuils : repères usuels de pose (armoires, comptoir, céramique, plancher flottant), à valider par l'admin. Ce ne sont
 * pas des tolérances du Code.
 */

import { quantitesDepuisReleve } from "@/lib/estimate/releve";
import { calculerForme, estEnBiais, estFormeLibre } from "../forme";
import { hauteurDuMur, type FicheSaisie, type MurSaisie, type TypeElementPiece } from "../types";
import { enPiPo, enPo, graviteParSeuils, MM_PAR_PI, nombre, type Constat, type LigneProposee, type ResultatVerification } from "./commun";

export interface SeuilsGeometrie {
  /** Équerre : écart mesuré au bout de cette longueur (4 pi, la largeur d'une feuille de gypse ou de deux caissons). */
  equerreBaseMm: number;
  /** Équerre : écart ≤ ceci sur la base → correct (1/8 po). */
  equerreOkMm: number;
  /** Équerre : écart > ceci sur la base → à corriger (1/4 po) ; entre les deux → à surveiller. */
  equerreCorrigerMm: number;
  /** Aplomb : faux aplomb ≤ ceci sur la hauteur du mur → correct (1/4 po, repère de pose d'armoires). */
  aplombOkMm: number;
  /** Aplomb : au-delà → à corriger (3/8 po : les armoires hautes et pleine hauteur ne joignent plus). */
  aplombCorrigerMm: number;
  /** Ventre (creux ou bosse sous une règle de 8 pi) : ≤ ceci → correct (1/8 po, repère de céramique grand format). */
  ventreOkMm: number;
  /** Ventre : au-delà → à corriger (1/4 po). */
  ventreCorrigerMm: number;
  /** Plancher : écart haut-bas ≤ ceci → correct (3/16 po, repère des planchers flottants sur 10 pi). */
  niveauOkMm: number;
  /** Plancher : au-delà → à corriger (3/8 po) ; entre les deux, rattrapable au ciment-colle ou à la sous-couche. */
  niveauCorrigerMm: number;
}

export const SEUILS_GEOMETRIE: SeuilsGeometrie = {
  equerreBaseMm: 1219,
  equerreOkMm: 3,
  equerreCorrigerMm: 6,
  aplombOkMm: 6,
  aplombCorrigerMm: 10,
  ventreOkMm: 3,
  ventreCorrigerMm: 6,
  niveauOkMm: 5,
  niveauCorrigerMm: 10,
};

/**
 * Autonivelant : repères de fiche technique (sac de 50 lb ≈ 0,5 pi³, environ 50 pi² à 1/8 po), épaisseur minimale
 * partout de 1/8 po, 10 % de perte. À valider avec le produit retenu.
 */
export const AUTONIVELANT = {
  volumeSacM3: 0.0142,
  epaisseurMinMm: 3,
  perte: 0.1,
  /** Apprêt : un contenant pour environ 300 pi². */
  apretPi2ParContenant: 300,
  /** Main-d'œuvre : 2 h de base (préparation, apprêt) + 1 h par 100 pi². */
  heuresBase: 2,
  heuresPar100Pi2: 1,
};

/** Main-d'œuvre proposée (heures), repères internes à valider. */
export const TEMPS = {
  chantournageCoin: 1,
  ajustementCaisson: 0.5,
  ragreagePar10PiLin: 1,
};

const ARMOIRES_BAS: ReadonlySet<TypeElementPiece> = new Set(["ARMOIRE_BASSE", "GARDE_MANGER", "VANITE", "EVIER", "LAVE_VAISSELLE", "PENINSULE"]);
const ARMOIRES_TOUTES: ReadonlySet<TypeElementPiece> = new Set([...ARMOIRES_BAS, "ARMOIRE_HAUTE", "HOTTE"]);
const SANITAIRES: ReadonlySet<TypeElementPiece> = new Set(["BAIN", "DOUCHE"]);

export interface OptionsGeometrie {
  seuils?: Partial<SeuilsGeometrie>;
  /**
   * Ventre de chaque mur (mm, par ref de mur), tant que la fiche ne le porte pas. Si la saisie a un champ `ventreMm`
   * sur le mur (fragment de schéma proposé dans la note du lot F), il est lu aussi ; l'option a priorité.
   */
  ventresMm?: Record<string, number | null | undefined>;
}

const nomMur = (m: MurSaisie, i: number) => m.nom?.trim() || `Mur ${i + 1}`;

export function verifierGeometrie(fiche: FicheSaisie, options: OptionsGeometrie = {}): ResultatVerification {
  const S = { ...SEUILS_GEOMETRIE, ...options.seuils };
  const constats: Constat[] = [];
  const manquantes: ResultatVerification["manquantes"] = [];
  const cuisineOuSdb = fiche.type === "CUISINE" || fiche.type === "SALLE_DE_BAIN";
  const surMur = (ref: string, types: ReadonlySet<TypeElementPiece>) => fiche.elements.filter((e) => e.murRef === ref && types.has(e.type));

  // ── Équerre (par coin) ────────────────────────────────────────────────────────────────────────────
  const n = fiche.murs.length;
  const complet = n >= 3 && fiche.murs.every((m) => m.longueur.mm !== null);
  const forme = complet && estFormeLibre(fiche) ? calculerForme(fiche) : null;
  if (n >= 3 && !complet) {
    manquantes.push({ id: "equerre:murs", domaine: "geometrie", cible: "piece", message: "Un mur n'est pas mesuré : l'équerrage ne peut pas être vérifié." });
  } else if (complet && (!forme || !formeDeterminee(fiche, forme.controles))) {
    manquantes.push({ id: "equerre:diagonale", domaine: "geometrie", cible: "piece", message: "Pas de diagonale : l'équerrage de la pièce est supposé, pas vérifié. Mesurez au moins une diagonale." });
  } else if (forme) {
    const mo = forme.moteur;
    if (mo.suspecte) {
      const ref = mo.suspecte.ref;
      constats.push({
        id: "equerre:suspecte", domaine: "geometrie", gravite: "surveiller",
        titre: "Une mesure ne concorde pas",
        phrase: `${ref.genre === "mur" ? nomMur(fiche.murs[ref.index], ref.index) : "Une diagonale"} ne concorde pas avec les autres mesures (${enPo(mo.suspecte.ecartMm)} d'écart) : l'équerrage ne sera fiable qu'après l'avoir reprise.`,
        details: [], cible: ref.genre === "mur" ? `mur:${fiche.murs[ref.index].ref}` : "piece", valeurMm: mo.suspecte.ecartMm, lignes: [],
      });
    } else {
      for (let i = 0; i < n; i++) {
        const j = (i - 1 + n) % n;
        const avant = fiche.murs[j], apres = fiche.murs[i];
        // Un mur en biais au cap non relevé n'a pas d'angle « attendu » : on ne juge pas ce coin.
        if ((estEnBiais(avant) && !avant.capFixe) || (estEnBiais(apres) && !apres.capFixe)) continue;
        if (avant.genre === "OUVERT" || apres.genre === "OUVERT") continue;
        const deg = mo.horsEquerre[i];
        const t = Math.tan((Math.abs(deg) * Math.PI) / 180);
        const surBase = Math.round(t * S.equerreBaseMm);
        const gravite = graviteParSeuils(surBase, S.equerreOkMm, S.equerreCorrigerMm);
        const plusLong = Math.max(avant.longueur.mm ?? 0, apres.longueur.mm ?? 0);
        const surMurLong = Math.round(t * plusLong);
        const lignes: LigneProposee[] = [];
        const armoiresCoin = [...surMur(avant.ref, ARMOIRES_BAS), ...surMur(apres.ref, ARMOIRES_BAS)];
        const details = [
          `Angle mesuré : ${nombre(90 + Math.abs(deg), 2)}° ou ${nombre(90 - Math.abs(deg), 2)}° au lieu de 90°.`,
          `Au bout du plus long des deux murs (${enPiPo(plusLong)}) : ${enPo(surMurLong)}.`,
        ];
        if (gravite === "corriger") {
          if (armoiresCoin.length && fiche.type === "CUISINE") {
            lignes.push({ code: "CHANTOURNAGE_COMPTOIR", libelle: "Chantournage du comptoir au mur", quantite: 1, unite: "coin", raison: `coin ${i + 1} hors d'équerre de ${enPo(surBase)} sur 4 pi` });
            lignes.push({ code: "MO_CHANTOURNAGE", libelle: "Main-d'œuvre : chantournage et ajustement au coin", quantite: TEMPS.chantournageCoin, unite: "h", raison: `coin ${i + 1}` });
          }
          if (armoiresCoin.length) {
            lignes.push({ code: "FILEUR_AJUSTEMENT", libelle: "Fileur d'ajustement (coin hors d'équerre)", quantite: 1, unite: "unité", raison: `rattraper ${enPo(surMurLong)} au coin ${i + 1}` });
          }
          if (cuisineOuSdb) details.push("Céramique de plancher : la première rangée partira en biais le long de ce mur ; coupes en pointe à prévoir.");
        }
        constats.push({
          id: `equerre:${apres.ref}`, domaine: "geometrie", gravite,
          titre: `Coin ${i + 1} ${gravite === "ok" ? "d'équerre" : "hors d'équerre"}`,
          phrase: gravite === "ok"
            ? `Le coin ${i + 1} (entre ${nomMur(avant, j)} et ${nomMur(apres, i)}) est d'équerre : ${enPo(surBase)} sur 4 pi.`
            : `Le coin ${i + 1} (entre ${nomMur(avant, j)} et ${nomMur(apres, i)}) est hors d'équerre de ${nombre(Math.abs(deg), 1)}°, soit ${enPo(surBase)} sur 4 pi.`,
          details, cible: `mur:${apres.ref}`, valeurMm: surBase, lignes,
        });
      }
    }
  }

  // ── Aplomb et ventre (par mur) ────────────────────────────────────────────────────────────────────
  fiche.murs.forEach((m, i) => {
    if (m.genre === "OUVERT") return;
    const nom = nomMur(m, i);
    const armoires = surMur(m.ref, ARMOIRES_TOUTES);
    const hautes = armoires.filter((e) => e.type === "ARMOIRE_HAUTE" || e.type === "GARDE_MANGER");
    const sanitaires = surMur(m.ref, SANITAIRES);
    const hauteur = hauteurDuMur(m, fiche.hauteurPlafond.mm ?? 2440);
    if (m.aplombMm == null) {
      if (armoires.length || sanitaires.length) manquantes.push({ id: `aplomb:${m.ref}`, domaine: "geometrie", cible: `mur:${m.ref}`, message: `${nom} : aplomb non vérifié (le mur reçoit ${armoires.length ? "des armoires" : "un bain ou une douche"}).` });
    } else {
      const v = Math.abs(m.aplombMm);
      const gravite = graviteParSeuils(v, S.aplombOkMm, S.aplombCorrigerMm);
      const sur8pi = hauteur > 0 ? Math.round((v * 8 * MM_PAR_PI) / hauteur) : v;
      const lignes: LigneProposee[] = [];
      if (gravite === "corriger" && armoires.length) {
        lignes.push({ code: "CALES", libelle: "Cales d'ajustement (armoires)", quantite: armoires.length * 4, unite: "unité", raison: `${nom} hors d'aplomb de ${enPo(v)} : 4 cales par caisson` });
        lignes.push({ code: "MO_AJUSTEMENT_ARMOIRES", libelle: "Main-d'œuvre : ajustement des caissons au mur", quantite: Math.max(1, armoires.length * TEMPS.ajustementCaisson), unite: "h", raison: `${nom} hors d'aplomb` });
        if (hautes.length) lignes.push({ code: "FILEUR_AJUSTEMENT", libelle: "Fileur d'ajustement (mur hors d'aplomb)", quantite: 1, unite: "unité", raison: `${nom} : les armoires hautes s'écartent de ${enPo(v)} en haut` });
      }
      if (gravite === "corriger" && sanitaires.length) {
        lignes.push({ code: "FOURRURES_MUR", libelle: "Fourrures pour redresser le mur", quantite: Math.ceil((m.longueur.mm ?? 0) / MM_PAR_PI), unite: "pi lin.", raison: `${nom} hors d'aplomb de ${enPo(v)} derrière ${sanitaires[0].type === "BAIN" ? "le bain" : "la douche"}` });
      }
      constats.push({
        id: `aplomb:${m.ref}`, domaine: "geometrie", gravite,
        titre: `${nom} ${gravite === "ok" ? "d'aplomb" : "hors d'aplomb"}`,
        phrase: gravite === "ok"
          ? `${nom} est d'aplomb (${enPo(v)} sur sa hauteur).`
          : `${nom} est hors d'aplomb de ${enPo(v)} sur ${enPiPo(hauteur)}${armoires.length ? " : les armoires ne colleront pas au mur sans cales" : ""}.`,
        details: [`Ramené sur 8 pi : ${enPo(sur8pi)}.`, ...(hautes.length && gravite !== "ok" ? ["Les armoires hautes et pleine hauteur montrent le plus l'écart (joint ouvert en haut)."] : [])],
        cible: `mur:${m.ref}`, valeurMm: v, lignes,
      });
    }

    const ventre = options.ventresMm?.[m.ref] ?? (m as MurSaisie & { ventreMm?: number | null }).ventreMm ?? null;
    if (ventre != null) {
      const v = Math.abs(ventre);
      const gravite = graviteParSeuils(v, S.ventreOkMm, S.ventreCorrigerMm);
      const lignes: LigneProposee[] = [];
      if (gravite === "corriger") {
        const piLin = Math.ceil((m.longueur.mm ?? 0) / MM_PAR_PI);
        if (piLin > 0) {
          lignes.push({ code: "RAGREAGE_MUR", libelle: "Ragréage du mur (composé)", quantite: piLin, unite: "pi lin.", raison: `${nom} : ventre de ${enPo(v)}` });
          lignes.push({ code: "MO_RAGREAGE", libelle: "Main-d'œuvre : ragréage", quantite: Math.max(1, Math.ceil((piLin / 10) * TEMPS.ragreagePar10PiLin * 2) / 2), unite: "h", raison: `${nom}` });
        }
        if (armoires.length) lignes.push({ code: "CALES", libelle: "Cales d'ajustement (armoires)", quantite: armoires.length * 2, unite: "unité", raison: `${nom} : ventre de ${enPo(v)} derrière les armoires` });
      }
      constats.push({
        id: `ventre:${m.ref}`, domaine: "geometrie", gravite,
        titre: `${nom} : ${gravite === "ok" ? "mur droit" : "ventre"}`,
        phrase: gravite === "ok" ? `${nom} est droit (${enPo(v)} sous la règle).` : `${nom} fait un ventre de ${enPo(v)} sous la règle${sanitaires.length || armoires.length ? " : à redresser avant la céramique ou les armoires" : ""}.`,
        details: [], cible: `mur:${m.ref}`, valeurMm: v, lignes,
      });
    }
  });

  // ── Niveau du plancher ────────────────────────────────────────────────────────────────────────────
  const ecart = fiche.plancherEcartMm;
  if (ecart == null) {
    if (cuisineOuSdb) manquantes.push({ id: "niveau:plancher", domaine: "geometrie", cible: "piece", message: "Plancher non vérifié au niveau : autonivelant et cales impossibles à prévoir." });
  } else {
    const v = Math.abs(ecart);
    const gravite = graviteParSeuils(v, S.niveauOkMm, S.niveauCorrigerMm);
    const lignes: LigneProposee[] = [];
    const details: string[] = [];
    const sol = quantitesDepuisReleve(fiche).quantites.surfacePlancher;
    if (gravite === "corriger") {
      if (sol && sol.valeur > 0) {
        const sacs = sacsAutonivelant(sol.valeur, v);
        const approx = sol.etat === "ESTIMEE" ? " (aire estimée)" : "";
        lignes.push({ code: "AUTONIVELANT_SAC", libelle: "Autonivelant (sacs)", quantite: sacs, unite: "sac", raison: `${nombre(sol.valeur, 0)} pi²${approx}, ${enPo(v)} à rattraper (épaisseur moyenne ${enPo(epaisseurMoyenne(v))})` });
        lignes.push({ code: "APPRET_AUTONIVELANT", libelle: "Apprêt pour autonivelant", quantite: Math.max(1, Math.ceil(sol.valeur / AUTONIVELANT.apretPi2ParContenant)), unite: "contenant", raison: `${nombre(sol.valeur, 0)} pi²` });
        lignes.push({ code: "MO_AUTONIVELANT", libelle: "Main-d'œuvre : préparation et coulée d'autonivelant", quantite: Math.round((AUTONIVELANT.heuresBase + (sol.valeur / 100) * AUTONIVELANT.heuresPar100Pi2) * 2) / 2, unite: "h", raison: `${nombre(sol.valeur, 0)} pi²` });
        details.push(`Calcul des sacs : aire × épaisseur moyenne (moitié de l'écart + ${enPo(AUTONIVELANT.epaisseurMinMm)} partout) + ${Math.round(AUTONIVELANT.perte * 100)} % de perte. Le vrai volume dépend de la carte des creux.`);
      } else {
        manquantes.push({ id: "niveau:aire", domaine: "geometrie", cible: "piece", message: "Aire du plancher inconnue (contour non mesuré) : sacs d'autonivelant impossibles à calculer." });
      }
    }
    const bas = fiche.elements.filter((e) => e.type === "ARMOIRE_BASSE" || e.type === "VANITE" || e.type === "ILOT" || e.type === "PENINSULE");
    if (gravite !== "ok" && bas.length) {
      lignes.push({ code: "CALES", libelle: "Cales d'ajustement (armoires)", quantite: bas.length * 4, unite: "unité", raison: `plancher hors niveau de ${enPo(v)} : mise à niveau des caissons du bas` });
      details.push("Les caissons du bas se mettent à niveau sur le point le plus HAUT du plancher : la plinthe se coupe au plus bas.");
    }
    if (gravite === "surveiller") details.push("Rattrapable en général au ciment-colle (céramique) ou à la sous-couche (plancher flottant).");
    constats.push({
      id: "niveau:plancher", domaine: "geometrie", gravite,
      titre: gravite === "ok" ? "Plancher de niveau" : "Plancher hors niveau",
      phrase: gravite === "ok" ? `Le plancher est de niveau (${enPo(v)} entre le point haut et le point bas).` : `Le plancher est hors niveau de ${enPo(v)} entre le point haut et le point bas.`,
      details, cible: "piece", valeurMm: v, lignes,
    });
  }

  return { constats, manquantes };
}

/**
 * Les VRAIES mesures (longueurs, diagonales, angles relevés) suffisent-elles à fixer la forme, sans supposer
 * l'équerre ? Il en faut 2n − 3 pour n murs (4 longueurs + 1 diagonale pour une pièce à 4 murs).
 */
function formeDeterminee(fiche: FicheSaisie, controles: { de: number; a: number; mm: number }[]): boolean {
  const n = fiche.murs.length;
  const diagonales = controles.filter((c) => c.de >= 0 && c.a >= 0 && c.de !== c.a && c.mm > 0).length;
  const reelles = fiche.murs.filter((m) => m.longueur.mm !== null).length + diagonales + fiche.murs.slice(1).filter((m) => m.capFixe).length;
  return reelles >= 2 * n - 3;
}

/** Épaisseur moyenne d'autonivelant pour rattraper un écart (pente régulière) : moitié de l'écart + le minimum partout. */
export function epaisseurMoyenne(ecartMm: number): number {
  return Math.abs(ecartMm) / 2 + AUTONIVELANT.epaisseurMinMm;
}

/** Nombre de sacs d'autonivelant pour une aire (pi²) et un écart haut-bas (mm). */
export function sacsAutonivelant(airePi2: number, ecartMm: number): number {
  const aireM2 = airePi2 * 0.09290304;
  const volume = aireM2 * (epaisseurMoyenne(ecartMm) / 1000) * (1 + AUTONIVELANT.perte);
  return Math.max(1, Math.ceil(volume / AUTONIVELANT.volumeSacM3));
}
