/**
 * Modèle de prix de l'entreprise — module PUR (utilisable client et serveur).
 * Sources : grilles réelles des 121 classeurs « Contrat Rapport » de l'admin.
 * Règle d'or : PRIX VENDU = coût interne × MARKUP (1,30 depuis le 2026-11-08, décision de l'admin ; 1,25 avant).
 */

// Valeurs de DÉPART (Exemple, et repli quand une option n'a rien d'écrit). Une autre organisation : sa politique de prix
// (PricingPolicy active), écrite dans chaque option à l'estimation (EstimationDetail.tauxHoraire / repasParJour,
// markup de lib/soumission-estimate.ts) — audit 2e organisation, M18.
export const TAUX_HORAIRE = 65; // $/h par employé
export const REPAS_JOUR = 30; // $/jour/employé
export const MARKUP = 1.3; // L'admin, 2026-11-08 : 1,30 (avant 1,25 ; les brouillons utilisaient déjà 1,30)

/**
 * FRAIS FIXES amortis par jour de chantier (section « Calcul Cout Équipement »
 * des classeurs de l'admin : montant annuel + assurance + gas ÷ jours d'usage),
 * POSTE PAR POSTE et PAR TYPE de soumission (décision d'Jean, 2026-11-06) :
 * - extérieur : camion + terrain + trailer + admin = 702 $/jour (inchangé) ;
 * - rénovation intérieure : camion + admin = 350 $/jour — pas de terrain ni de trailer à
 *   l'intérieur, et l'admin est VOLONTAIREMENT réduit de 250 à 100 (prix plus compétitif).
 *   ⚠️ 350 $ est un PRIX, pas le coût réel d'une journée intérieure (camion 250 + admin 250).
 * Pour ajuster un poste : le changer ici, le total suit (fraisFixesPour).
 */
export type TypeFraisFixes = "EXTERIEUR" | "RENOVATION_INTERIEURE";

export interface PosteFraisFixes {
  nom: string;
  parJour: number;
}

export const FRAIS_FIXES_PAR_TYPE: Record<TypeFraisFixes, PosteFraisFixes[]> = {
  EXTERIEUR: [
    { nom: "Camion (paiement + assurance + gas)", parJour: 250 },
    { nom: "Terrain", parJour: 162 },
    { nom: "Trailer", parJour: 40 },
    { nom: "Admin", parJour: 250 },
  ],
  RENOVATION_INTERIEURE: [
    { nom: "Camion (paiement + assurance + gas)", parJour: 250 },
    { nom: "Admin", parJour: 100 },
  ],
};

/** Postes et total des frais fixes par jour pour un type de soumission (NULL / inconnu = extérieur). */
export function fraisFixesPour(type: string | null | undefined): { type: TypeFraisFixes; postes: PosteFraisFixes[]; total: number } {
  const t: TypeFraisFixes = type === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
  const postes = FRAIS_FIXES_PAR_TYPE[t];
  return { type: t, postes, total: postes.reduce((s, f) => s + f.parJour, 0) };
}

/**
 * COÛT RÉEL des frais fixes par jour de chantier POINTÉ — utilisé SEULEMENT par le rapport
 * « Prévu vs réel » (lib/prevu-reel.ts). Ce n'est PAS la même chose que FRAIS_FIXES_PAR_TYPE.
 *
 * ⚠️ NE PAS « CORRIGER » POUR ALIGNER LES DEUX TABLES (décision d'Jean, 2026-11-06) :
 * le coût réel et le taux d'estimation sont deux nombres DIFFÉRENTS, exprès.
 * - Sur une job intérieure, le camion (250) et l'admin (250) ne disparaissent pas : seuls le
 *   terrain et le trailer disparaissent. Coût réel intérieur = 250 + 250 = 500 $/jour.
 * - Le taux d'estimation intérieur (350 $ : camion 250 + admin 100) est un CHOIX COMMERCIAL
 *   d'Jean : il absorbe volontairement 150 $/jour d'administration pour être compétitif.
 * - Le rapport doit MONTRER cet écart (prévu 350 → réel 500), pas l'effacer.
 * Trois valeurs à ne jamais confondre :
 *   taux d'estimation, rénovation : 350 $/jour (camion 250 + admin 100) — FRAIS_FIXES_PAR_TYPE ;
 *   coût réel, rénovation         : 500 $/jour (camion 250 + admin 250) — ci-dessous ;
 *   extérieur                     : 702 $/jour des deux côtés, inchangé.
 * (Le taux d'estimation entre dans le coût de l'estimation, multiplié ensuite par la marge.)
 */
export const COUT_REEL_FRAIS_FIXES_PAR_TYPE: Record<TypeFraisFixes, PosteFraisFixes[]> = {
  EXTERIEUR: FRAIS_FIXES_PAR_TYPE.EXTERIEUR,
  RENOVATION_INTERIEURE: [
    { nom: "Camion (paiement + assurance + gas)", parJour: 250 },
    { nom: "Admin", parJour: 250 },
  ],
};

/** Coût réel des frais fixes par jour pointé, pour un type de chantier (NULL / inconnu = extérieur). */
export function coutReelFraisFixesPour(type: string | null | undefined): { type: TypeFraisFixes; postes: PosteFraisFixes[]; total: number } {
  const t: TypeFraisFixes = type === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
  const postes = COUT_REEL_FRAIS_FIXES_PAR_TYPE[t];
  return { type: t, postes, total: postes.reduce((s, f) => s + f.parJour, 0) };
}

/**
 * REPLI — taux appliqué à toute option SANS taux écrit (brouillons estimés avant le
 * 2026-11-06 : le taux n'y était pas figé). C'est le taux d'alors, 702 $/jour pour TOUS
 * les types : un brouillon existant ne change jamais de prix tout seul. NE PAS le relier
 * aux tables ci-dessus (le test soumission-pricing.test.ts l'interdit).
 */
export const FRAIS_FIXES_REPLI = 702;

/** @deprecated Ancien nom du repli (lu par lib/prevu-reel.ts — calcul non modifié). */
export const FRAIS_FIXES_JOUR = FRAIS_FIXES_REPLI;

/** Taux réellement appliqué à une option : celui écrit dans l'option, sinon le repli. */
export const tauxFraisFixes = (d: { fraisFixesParJour?: number }) => d.fraisFixesParJour ?? FRAIS_FIXES_REPLI;

const LIBELLE_TYPE_FRAIS: Record<TypeFraisFixes, string> = {
  EXTERIEUR: "travaux extérieurs",
  RENOVATION_INTERIEURE: "rénovation intérieure",
};
const nomCourt = (p: PosteFraisFixes) => p.nom.split(" (")[0];
const enLigne = (postes: PosteFraisFixes[]) => postes.map((p) => `${nomCourt(p)} ${p.parJour} $`).join(" + ");

/**
 * Ce qu'on affiche sous la case « Frais fixes » d'une option : d'où vient le taux
 * réellement appliqué, et son détail par poste. Jamais un nombre tapé à la main.
 */
export function explicationFraisFixes(
  d: { fraisFixesParJour?: number },
  type: string | null | undefined,
): { taux: number; origine: "type" | "repli" | "manuel"; texte: string } {
  const t = fraisFixesPour(type);
  const taux = tauxFraisFixes(d);
  const duType = `${enLigne(t.postes)} = ${t.total} $/jour (${LIBELLE_TYPE_FRAIS[t.type]})`;
  if (d.fraisFixesParJour === undefined) {
    return {
      taux,
      origine: "repli",
      texte: `Taux d'avant le 6 novembre 2026 : ${FRAIS_FIXES_REPLI} $/jour, gardé pour ce brouillon. Taux actuel : ${duType}.`,
    };
  }
  if (taux === t.total) return { taux, origine: "type", texte: duType };
  return { taux, origine: "manuel", texte: `Taux saisi à la main : ${taux} $/jour. Taux du type : ${duType}.` };
}

/** Tarifs de location : $/jour, $/semaine, $/mois (grille des classeurs). */
export const LOCATION: Record<string, { jour: number; semaine: number; mois: number }> = {
  "Machine à pression": { jour: 100, semaine: 359, mois: 761 },
  "Plaque vibrante 12″": { jour: 59, semaine: 187, mois: 446 },
  "Plaque vibrante 18″": { jour: 76, semaine: 223, mois: 514 },
  "Brouette motorisée": { jour: 249, semaine: 699, mois: 1899 },
  "Pelle 0.8T": { jour: 285, semaine: 900, mois: 2600 },
  "Pelle 1.7T": { jour: 310, semaine: 974, mois: 2860 },
  "Pelle 2.7T": { jour: 395, semaine: 1225, mois: 3225 },
  "SkidSteer Kubota": { jour: 475, semaine: 1640, mois: 4295 },
  "Trailer dompeur": { jour: 164, semaine: 820, mois: 3280 },
};

/**
 * Prix matériaux INDEXÉS depuis les grilles réelles de l'admin (médianes observées).
 * NB : pas de liste Rinox dans les classeurs — à indexer quand l'admin la fournit.
 */
export const MATERIAUX_CONNUS: { nom: string; unite: string; prixUnitaire: number }[] = [
  { nom: "Pavé — gamme supérieure", unite: "pi²", prixUnitaire: 21.79 },
  { nom: "Pavé — gamme moyenne", unite: "pi²", prixUnitaire: 12.87 },
  { nom: "Pavé — gamme économique", unite: "pi²", prixUnitaire: 11.69 },
  { nom: "Bordure aluminium 8 pi", unite: "un", prixUnitaire: 46.24 },
  { nom: "Bordure plastique 8 pi", unite: "un", prixUnitaire: 21.99 },
  { nom: "Sable polymère Techniseal Nextgel HP", unite: "sac", prixUnitaire: 75.89 },
  { nom: "Sable polymère Techniseal SmartSand", unite: "sac", prixUnitaire: 54.71 },
  { nom: "Pierre 0 ¾", unite: "tonne", prixUnitaire: 20.7 },
  { nom: "Poussière de pierre", unite: "tonne", prixUnitaire: 22 },
  { nom: "Géotextile", unite: "pi²", prixUnitaire: 0.35 },
  { nom: "Blocs muret", unite: "pi² de face", prixUnitaire: 14 },
  { nom: "Tourbe", unite: "pi²", prixUnitaire: 0.6 },
  { nom: "Terre", unite: "verge³", prixUnitaire: 35 },
  { nom: "Disposition / conteneur", unite: "un", prixUnitaire: 450 },
];

export interface EstimationDetail {
  mainOeuvre: { employes: number; jours: number; heuresParJour: number };
  equipement: { nom: string; jours: number }[];
  materiaux: { nom: string; quantite: number; unite: string; prixUnitaire: number }[];
  /**
   * $/jour de frais fixes, ÉCRIT dans l'option à l'estimation (fraisFixesPour(type).total)
   * ou saisi à la main. Absent (brouillons d'avant le 2026-11-06) → FRAIS_FIXES_REPLI.
   */
  fraisFixesParJour?: number;
  /** $/h par employé ÉCRIT à l'estimation (autre organisation : sa politique de prix). Absent → TAUX_HORAIRE. */
  tauxHoraire?: number;
  /** $/jour/employé de repas ÉCRIT à l'estimation (autre organisation : sa politique). Absent → REPAS_JOUR. */
  repasParJour?: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Coût de location optimisé : bascule au tarif semaine/mois selon la durée. */
export function coutLocation(nom: string, jours: number): number {
  const t = LOCATION[nom] ?? { jour: 200, semaine: 700, mois: 2100 };
  if (jours >= 18) return r2((jours / 20) * t.mois);
  if (jours >= 4.5) return r2((jours / 5) * t.semaine);
  return r2(jours * t.jour);
}

export interface CoutCalcule {
  coutMo: number;
  repas: number;
  coutEquipement: number;
  coutMateriaux: number;
  coutFraisFixes: number;
  coutTotal: number;
  /** Prix vendu HT = coût × markup, arrondi aux 5 $. */
  prixHT: number;
}

/**
 * Calcule le coût complet d'une option et son prix vendu.
 * `markup` : règle de base × MARKUP (1,30), ajustée dynamiquement selon la santé
 * financière et les rapports de chantier (voir soumission-ajustement.ts).
 */
export function calculerCout(d: EstimationDetail, markup: number = MARKUP): CoutCalcule {
  const coutMo = r2(d.mainOeuvre.employes * d.mainOeuvre.jours * d.mainOeuvre.heuresParJour * (d.tauxHoraire ?? TAUX_HORAIRE));
  const repas = r2(d.mainOeuvre.employes * d.mainOeuvre.jours * (d.repasParJour ?? REPAS_JOUR));
  const coutEquipement = r2(d.equipement.reduce((s, e) => s + coutLocation(e.nom, e.jours), 0));
  const coutMateriaux = r2(d.materiaux.reduce((s, m) => s + m.quantite * m.prixUnitaire, 0));
  // Frais fixes de l'entreprise, amortis par jour de chantier
  const coutFraisFixes = r2(d.mainOeuvre.jours * tauxFraisFixes(d));
  const coutTotal = r2(coutMo + repas + coutEquipement + coutMateriaux + coutFraisFixes);
  const prixHT = Math.max(0, Math.round((coutTotal * markup) / 5) * 5);
  return { coutMo, repas, coutEquipement, coutMateriaux, coutFraisFixes, coutTotal, prixHT };
}
