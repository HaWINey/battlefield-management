/**
 * Cuisine (plan mesures-reekon § 7, lot F) — PUR :
 *   - longueur disponible par mur pour des armoires (entre les coins, les ouvertures et les obstacles) ;
 *   - fileurs calculés pour des caissons standards (meilleure combinaison et fileur restant) ;
 *   - centrage de l'évier sous la fenêtre (décalage à prévoir) ;
 *   - hauteur et profondeur disponibles sous une retombée.
 *
 * La fiche décrit l'EXISTANT : les armoires existantes ne bloquent rien (elles seront remplacées) ; seuls les
 * portes, ouvertures, fenêtres basses et obstacles fixes (colonne, gaine, calorifère, escalier) réduisent la place.
 * Les hauteurs et largeurs standards sont des repères usuels de fabricants, à valider.
 */

import { DIMENSIONS_COURANTES } from "../croquis-elements";
import { calculerPlan, type ElementCalcule, type MurCalcule, type PlanCalcule } from "../geometrie";
import type { FicheSaisie, TypeElementPiece } from "../types";
import { enPiPo, enPo, graviteParSeuils, MM_PAR_PO, po, type Constat, type Gravite, type LigneProposee, type MesureManquante, type ResultatVerification } from "./commun";

/** Largeurs standards de caissons (po), du plus large au plus étroit. */
export const LARGEURS_CAISSONS_PO = [36, 33, 30, 27, 24, 21, 18, 15, 12, 9] as const;
/** Fileur minimal à chaque bout contre un mur : 1/2 po, pour que les portes et tiroirs ouvrent sans frotter (repère usuel). */
export const FILEUR_MIN_BOUT_MM = po(0.5);
/** Au-delà de 3 po de fileur, l'écart se voit : à surveiller (repère usuel). */
export const FILEUR_MAX_MM = po(3);
/** Cadrage de porte ou d'ouverture à laisser de chaque côté : 2 1/2 po (moulure courante). */
export const CADRAGE_MM = po(2.5);
/** Hauteur du comptoir fini : 36 po (repère usuel). */
export const HAUTEUR_COMPTOIR_MM = po(36);
/** Dosseret minimal visible sous une fenêtre : 4 po (repère usuel). */
export const DOSSERET_MIN_MM = po(4);
/** Bas des armoires hautes : 54 po du plancher (comptoir 36 po + 18 po de dégagement, repère usuel). */
export const BAS_ARMOIRES_HAUTES_MM = po(54);
/** Hauteurs standards d'armoires hautes (po). */
export const HAUTEURS_ARMOIRES_HAUTES_PO = [42, 39, 36, 30, 24, 18, 15, 12] as const;
/** Profondeur d'un caisson du bas (24 po) : un coin en L la « prend » sur un des deux murs. */
export const PROFONDEUR_CAISSON_BAS_MM = po(24);
export const PROFONDEUR_ARMOIRE_HAUTE_MM = DIMENSIONS_COURANTES.ARMOIRE_HAUTE.profondeur;
/** Centrage de l'évier : ≤ 1/2 po → centré ; > 2 po → à corriger (ça se voit sous la fenêtre). */
export const CENTRAGE_OK_MM = po(0.5);
export const CENTRAGE_CORRIGER_MM = po(2);
/** Main-d'œuvre proposée pour déplacer l'évier et son drain (repère interne à valider). */
export const HEURES_DEPLACEMENT_EVIER = 3;

/** Obstacles fixes au sol qui empêchent un caisson du bas ; ceux qui montent jusqu'au plafond bloquent aussi le haut. */
const BLOQUE_BAS: ReadonlySet<TypeElementPiece> = new Set(["COLONNE", "GAINE", "RADIATEUR", "ESCALIER", "PLATEFORME"]);
const BLOQUE_HAUT: ReadonlySet<TypeElementPiece> = new Set(["COLONNE", "GAINE", "ESCALIER"]);

export interface Troncon { debutMm: number; finMm: number; longueurMm: number; /** Bouts contre un mur (pas contre une porte) : il faut un fileur. */ boutsContreMur: 0 | 1 | 2 }
export interface PlaceMur { murRef: string; nom: string; longueurMm: number; bas: Troncon[]; haut: Troncon[]; incertain: string[] }

type Intervalle = [number, number];

function soustraire(total: Intervalle, blocs: Intervalle[]): Intervalle[] {
  const tries = blocs.map(([a, b]) => [Math.max(total[0], a), Math.min(total[1], b)] as Intervalle).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const res: Intervalle[] = [];
  let curseur = total[0];
  for (const [a, b] of tries) {
    if (a > curseur) res.push([curseur, a]);
    curseur = Math.max(curseur, b);
  }
  if (curseur < total[1]) res.push([curseur, total[1]]);
  return res;
}

/** Virage vers la droite (coin rentrant de 90°, là où deux rangées d'armoires se rencontrent). */
const coinRentrant = (avant: MurCalcule, apres: MurCalcule) => avant.sens[0] * apres.sens[1] - avant.sens[1] * apres.sens[0] > 0.5;

/** Longueur disponible pour des armoires sur chaque mur mesuré. */
export function placeParMur(fiche: FicheSaisie, plan: PlanCalcule = calculerPlan(fiche)): PlaceMur[] {
  const n = plan.murs.length;
  const bruts = plan.murs.map((mur, i) => {
    const saisie = fiche.murs[i];
    const incertain: string[] = [];
    if (saisie.genre === "OUVERT" || saisie.longueur.mm === null) return null;
    const L = saisie.longueur.mm;
    const blocsBas: Intervalle[] = [], blocsHaut: Intervalle[] = [];
    const ouverturesBouts = new Set<number>(); // positions où un tronçon s'arrête sur une ouverture (pas de fileur)
    for (const e of plan.elements.filter((x) => x.murRef === mur.ref)) {
      const s = fiche.elements.find((x) => x.ref === e.ref);
      // Un tronçon qui s'arrête sur le cadrage d'une ouverture n'a pas besoin de fileur ; contre un obstacle, oui.
      const blocage = (bas: boolean, haut: boolean, marge = 0) => {
        if (e.etatPosition === "SCHEMATIQUE") { incertain.push(`${e.libelle} : position non mesurée`); return; }
        const iv: Intervalle = [e.positionMm - marge, e.positionMm + e.largeurMm + marge];
        if (bas) blocsBas.push(iv);
        if (haut) blocsHaut.push(iv);
        if (marge > 0) ouverturesBouts.add(Math.round(iv[0])).add(Math.round(iv[1]));
      };
      if (e.type === "PORTE" || e.type === "OUVERTURE") blocage(true, true, CADRAGE_MM);
      else if (e.type === "FENETRE") {
        const allege = s?.hauteurSol.mm ?? null;
        if (allege === null) incertain.push(`${e.libelle} : hauteur d'allège non mesurée`);
        blocage(allege !== null && allege < HAUTEUR_COMPTOIR_MM, true, CADRAGE_MM);
      } else if (BLOQUE_BAS.has(e.type)) blocage(true, BLOQUE_HAUT.has(e.type));
    }
    const tronc = (ivs: Intervalle[]): Troncon[] => ivs.map(([a, b]) => {
      const contre = (x: number) => (x <= 0.5 || x >= L - 0.5 ? true : !ouverturesBouts.has(Math.round(x)));
      return { debutMm: Math.round(a), finMm: Math.round(b), longueurMm: Math.round(b - a), boutsContreMur: ((contre(a) ? 1 : 0) + (contre(b) ? 1 : 0)) as 0 | 1 | 2 };
    });
    return { murRef: mur.ref, nom: mur.nom, longueurMm: L, bas: tronc(soustraire([0, L], blocsBas)), haut: tronc(soustraire([0, L], blocsHaut)), incertain };
  });
  // Coin rentrant : la rangée du mur précédent prend le coin ; ce mur-ci commence après sa profondeur.
  bruts.forEach((m, i) => {
    const avant = bruts[(i - 1 + n) % n];
    if (!m || !avant || n < 3 || !coinRentrant(plan.murs[(i - 1 + n) % n], plan.murs[i])) return;
    const prendre = (liste: Troncon[], listeAvant: Troncon[], prof: number) => {
      const premier = liste[0], dernierAvant = listeAvant[listeAvant.length - 1];
      if (!premier || premier.debutMm > 1 || !dernierAvant || dernierAvant.finMm < avant.longueurMm - 1) return;
      premier.debutMm += prof;
      premier.longueurMm = Math.max(0, premier.finMm - premier.debutMm);
    };
    prendre(m.bas, avant.bas, PROFONDEUR_CAISSON_BAS_MM);
    prendre(m.haut, avant.haut, PROFONDEUR_ARMOIRE_HAUTE_MM);
  });
  return bruts.filter((x): x is PlaceMur => x !== null).map((m) => ({ ...m, bas: m.bas.filter((t) => t.longueurMm > 0), haut: m.haut.filter((t) => t.longueurMm > 0) }));
}

export interface Combinaison {
  /** Caissons choisis (po), du plus large au plus étroit. */
  caissonsPo: number[];
  totalMm: number;
  /** Ce qui reste à combler en fileurs (mm). */
  fileurMm: number;
  /** Fileur à chaque bout contre un mur (mm) ; null s'il n'y a pas de bout contre un mur (un seul fileur). */
  fileurParBoutMm: number | null;
}

/**
 * Meilleure combinaison de caissons standards pour une longueur : le plus de longueur couverte (le moins de
 * fileur), puis le moins de caissons. Les largeurs étant toutes des multiples de 3 po, le fileur reste sous 3 po
 * dès que la longueur dépasse 9 po. Programmation dynamique au pouce près.
 */
export function meilleureCombinaison(longueurMm: number, boutsContreMur: 0 | 1 | 2 = 2, largeursPo: readonly number[] = LARGEURS_CAISSONS_PO, fileurMinBoutMm = FILEUR_MIN_BOUT_MM): Combinaison {
  const utile = longueurMm - boutsContreMur * fileurMinBoutMm;
  // + 0,5 mm : les mesures sont des mm ENTIERS arrondis (36 po = 914 mm, pas 914,4).
  const N = Math.max(0, Math.floor((utile + 0.5) / MM_PAR_PO));
  const nb = new Array<number>(N + 1).fill(Infinity);
  nb[0] = 0;
  for (let t = 1; t <= N; t++) for (const w of largeursPo) if (w <= t && nb[t - w] + 1 < nb[t]) nb[t] = nb[t - w] + 1;
  let t = N;
  while (t > 0 && nb[t] === Infinity) t--;
  const caissonsPo: number[] = [];
  let reste = t;
  const larges = [...largeursPo].sort((a, b) => b - a);
  while (reste > 0) {
    const w = larges.find((x) => x <= reste && nb[reste - x] === nb[reste] - 1)!;
    caissonsPo.push(w);
    reste -= w;
  }
  caissonsPo.sort((a, b) => b - a);
  const totalMm = Math.round(t * MM_PAR_PO);
  const fileurMm = Math.max(0, Math.round(longueurMm - totalMm));
  return { caissonsPo, totalMm, fileurMm, fileurParBoutMm: boutsContreMur ? Math.round(fileurMm / boutsContreMur) : null };
}

export interface OptionsCuisine { largeursPo?: readonly number[] }

const centre = (e: ElementCalcule) => e.positionMm + e.largeurMm / 2;

export function verifierCuisine(fiche: FicheSaisie, options: OptionsCuisine = {}, plan: PlanCalcule = calculerPlan(fiche)): ResultatVerification {
  const constats: Constat[] = [];
  const manquantes: MesureManquante[] = [];
  const nonMesures = fiche.murs.filter((m) => m.genre !== "OUVERT" && m.longueur.mm === null);
  if (nonMesures.length) manquantes.push({ id: "cuisine:murs", domaine: "cuisine", cible: `mur:${nonMesures[0].ref}`, message: `${nonMesures.length} mur${nonMesures.length > 1 ? "s" : ""} non mesuré${nonMesures.length > 1 ? "s" : ""} : longueur d'armoires et fileurs impossibles à calculer.` });

  // ── Longueur disponible et fileurs ──────────────────────────────────────────────────────────────
  for (const place of placeParMur(fiche, plan)) {
    for (const t of place.bas) {
      if (t.longueurMm < po(9)) continue;
      const c = meilleureCombinaison(t.longueurMm, t.boutsContreMur, options.largeursPo);
      const gravite: Gravite = c.fileurMm > FILEUR_MAX_MM ? "surveiller" : "ok";
      const nbFileurs = c.fileurMm > 0 ? Math.max(1, t.boutsContreMur) : 0;
      const lignes: LigneProposee[] = nbFileurs ? [{ code: "FILEUR", libelle: "Fileur d'armoire", quantite: nbFileurs, unite: "unité", raison: `${place.nom} : ${enPo(c.fileurMm)} à combler sur ${enPo(t.longueurMm)}` }] : [];
      const ou = t.debutMm === 0 && t.finMm === place.longueurMm ? "d'un coin à l'autre" : `de ${enPo(t.debutMm)} à ${enPo(t.finMm)} depuis le début du mur`;
      constats.push({
        id: `fileurs:${place.murRef}:${t.debutMm}`, domaine: "cuisine", gravite,
        titre: `${place.nom} : ${enPiPo(t.longueurMm)} pour des armoires`,
        phrase: `${place.nom} : ${enPo(t.longueurMm)} disponibles ${ou} → ${c.caissonsPo.join(" + ")} po, fileur de ${enPo(c.fileurMm)}${c.fileurParBoutMm !== null && t.boutsContreMur === 2 ? ` (${enPo(c.fileurParBoutMm)} à chaque bout)` : ""}.`,
        details: [
          `${c.caissonsPo.length} caisson${c.caissonsPo.length > 1 ? "s" : ""} standards, ${enPo(c.totalMm)} au total.`,
          ...(t.boutsContreMur ? [`Au moins ${enPo(FILEUR_MIN_BOUT_MM)} de fileur contre chaque mur pour que les portes ouvrent.`] : []),
          ...place.incertain.map((x) => `Incertain : ${x}.`),
        ],
        cible: `mur:${place.murRef}`, valeurMm: c.fileurMm, lignes,
      });
    }
    for (const x of place.incertain) manquantes.push({ id: `cuisine:incertain:${place.murRef}:${x}`, domaine: "cuisine", cible: `mur:${place.murRef}`, message: `${place.nom} — ${x} : longueur disponible incertaine.` });
  }

  // ── Évier sous la fenêtre ───────────────────────────────────────────────────────────────────────
  const elements = plan.elements;
  for (const fen of elements.filter((e) => e.type === "FENETRE")) {
    const saisie = fiche.elements.find((x) => x.ref === fen.ref);
    const evier = elements.find((e) => e.type === "EVIER" && e.murRef === fen.murRef && e.etatPosition !== "SCHEMATIQUE");
    const plomb = elements.find((e) => (e.type === "PLOMBERIE" || e.type === "DRAIN") && e.murRef === fen.murRef && e.etatPosition !== "SCHEMATIQUE");
    if (!evier && !plomb) continue; // pas d'évier sur ce mur : rien à centrer
    if (fen.etatPosition === "SCHEMATIQUE" || fen.etatLargeur === "SCHEMATIQUE") {
      manquantes.push({ id: `centrage:${fen.ref}`, domaine: "cuisine", cible: `element:${fen.ref}`, message: "Position ou largeur de la fenêtre non mesurée : centrage de l'évier impossible." });
      continue;
    }
    const allege = saisie?.hauteurSol.mm ?? null;
    if (allege === null) {
      manquantes.push({ id: `allege:${fen.ref}`, domaine: "cuisine", cible: `element:${fen.ref}`, message: "Pas de hauteur d'allège : centrage de l'évier impossible (la fenêtre passe-t-elle au-dessus du comptoir ?)." });
      continue;
    }
    const mur = plan.murs.find((m) => m.ref === fen.murRef);
    const nomMur = mur?.nom ?? "le mur";
    if (allege < HAUTEUR_COMPTOIR_MM + DOSSERET_MIN_MM) {
      const sous = allege < HAUTEUR_COMPTOIR_MM;
      constats.push({
        id: `allege:${fen.ref}`, domaine: "cuisine", gravite: sous ? "corriger" : "surveiller",
        titre: "Fenêtre basse au-dessus de l'évier",
        phrase: sous
          ? `L'allège de la fenêtre (${enPo(allege)}) est plus basse que le comptoir (36 po) : le comptoir la coupe.`
          : `L'allège de la fenêtre (${enPo(allege)}) ne laisse que ${enPo(allege - HAUTEUR_COMPTOIR_MM)} de dosseret au-dessus du comptoir.`,
        details: [`Comptoir à ${enPo(HAUTEUR_COMPTOIR_MM)}, dosseret d'au moins ${enPo(DOSSERET_MIN_MM)} (repères usuels).`],
        cible: `element:${fen.ref}`, valeurMm: allege - HAUTEUR_COMPTOIR_MM, lignes: [],
      });
    }
    const centreFen = centre(fen);
    const reference = evier ?? plomb!;
    const decalage = Math.round(centre(reference) - centreFen);
    const gravite = graviteParSeuils(decalage, CENTRAGE_OK_MM, CENTRAGE_CORRIGER_MM);
    const sens = decalage > 0 ? "vers la fin du mur" : "vers le début du mur";
    const quoi = evier ? "L'évier" : "L'entrée de plomberie";
    const debutCaisson = Math.round(centreFen - po(18));
    const lignes: LigneProposee[] = gravite === "corriger"
      ? [{ code: "MO_DEPLACEMENT_EVIER", libelle: "Main-d'œuvre : déplacer l'évier et son drain pour le centrer", quantite: HEURES_DEPLACEMENT_EVIER, unite: "h", raison: `${enPo(decalage)} de décalage sous la fenêtre (${nomMur})` }]
      : [];
    constats.push({
      id: `centrage:${fen.ref}`, domaine: "cuisine", gravite,
      titre: gravite === "ok" ? "Évier centré sous la fenêtre" : "Évier décentré sous la fenêtre",
      phrase: gravite === "ok"
        ? `${quoi} est centré sous la fenêtre (${enPo(decalage)} d'écart).`
        : `${quoi} est décalé de ${enPo(decalage)} ${sens} par rapport au centre de la fenêtre.`,
      details: [
        `Centre de la fenêtre à ${enPo(centreFen)} du début de ${nomMur}.`,
        `Caisson d'évier de 36 po centré : de ${enPo(debutCaisson)} à ${enPo(debutCaisson + po(36))} depuis le début du mur.`,
        ...(evier && plomb ? [`Plomberie à ${enPo(Math.round(centre(plomb) - centreFen))} du centre de la fenêtre.`] : []),
      ],
      cible: `element:${reference.ref}`, valeurMm: decalage, lignes,
    });
  }

  // ── Retombée (soffite) ──────────────────────────────────────────────────────────────────────────
  for (const r of elements.filter((e) => e.type === "RETOMBEE")) {
    const saisie = fiche.elements.find((x) => x.ref === r.ref);
    const libre = saisie?.hauteurSol.mm ?? null;
    if (libre === null) {
      manquantes.push({ id: `retombee:${r.ref}`, domaine: "cuisine", cible: `element:${r.ref}`, message: "Retombée : hauteur libre dessous non mesurée, hauteur des armoires du haut impossible à prévoir." });
      continue;
    }
    const dispo = libre - BAS_ARMOIRES_HAUTES_MM;
    const hauteurPo = HAUTEURS_ARMOIRES_HAUTES_PO.find((h) => po(h) <= dispo) ?? null;
    const prof = saisie?.profondeur.mm ?? null;
    const gravite: Gravite = hauteurPo === null ? "corriger" : hauteurPo < 30 ? "surveiller" : "ok";
    const details = [`Hauteur libre sous la retombée : ${enPo(libre)} ; bas des armoires hautes à ${enPo(BAS_ARMOIRES_HAUTES_MM)} (comptoir + 18 po).`];
    if (prof !== null) {
      const ecart = prof - PROFONDEUR_ARMOIRE_HAUTE_MM;
      details.push(ecart >= 0
        ? `La retombée (${enPo(prof)}) est plus profonde que les armoires hautes (${enPo(PROFONDEUR_ARMOIRE_HAUTE_MM)}) : elle dépasse de ${enPo(ecart)} ; moulure ou armoires plus profondes pour affleurer.`
        : `Les armoires hautes (${enPo(PROFONDEUR_ARMOIRE_HAUTE_MM)}) dépassent la retombée (${enPo(prof)}) de ${enPo(-ecart)}.`);
    } else manquantes.push({ id: `retombee-prof:${r.ref}`, domaine: "cuisine", cible: `element:${r.ref}`, message: "Retombée : profondeur non mesurée, affleurement des armoires du haut impossible à vérifier." });
    constats.push({
      id: `retombee:${r.ref}`, domaine: "cuisine", gravite,
      titre: "Armoires du haut sous la retombée",
      phrase: hauteurPo === null
        ? `Sous la retombée, il ne reste que ${enPo(Math.max(0, dispo))} au-dessus de 54 po : pas de place pour des armoires du haut standards.`
        : `Sous la retombée : armoires du haut de ${hauteurPo} po au plus (${enPo(dispo)} disponibles au-dessus de 54 po).`,
      details, cible: `element:${r.ref}`, valeurMm: dispo, lignes: [],
    });
  }

  return { constats, manquantes };
}
