/**
 * Ajustement des prix dans le temps (plan §3.5, lot H4) — module PUR.
 *
 * Prix en dollars d'aujourd'hui = prix × indice(aujourd'hui) / indice(date du document). L'indice vient de la table de
 * plateforme `IndicePrix` (série IPPCR_QC : indice des prix de la construction de bâtiments résidentiels de Statistique
 * Canada, RMR de Québec, saisi par la plateforme chaque trimestre ; décision 5 de l'admin).
 *
 * VALEUR PAR DÉFAUT (table vide ou date hors de la série) : 4 % par an, composé au mois. Ordre de grandeur de l'indice
 * résidentiel de Québec sur 2015-2025 (environ +15 % en 2021, +12 % en 2022, puis 3 à 4 % par an) : la moyenne
 * longue tourne autour de 4 à 5 %. On retient 4 % pour ne pas gonfler les vieux prix ; c'est un REPLI, signalé à l'écran
 * (« indice par défaut »), à remplacer dès que les valeurs du trimestre sont saisies.
 */

export const SERIE_INDICE_DEFAUT = "IPPCR_QC";
export const TAUX_ANNUEL_DEFAUT = 0.04;
/** Pondération par récence : une donnée de 18 mois pèse la moitié d'une donnée d'aujourd'hui. */
export const DEMI_VIE_MOIS = 18;
/** Données de plus de 5 ans : exclues des statistiques par défaut. */
export const AGE_MAX_MOIS = 60;
/** Taux horaire, marges et frais : seulement les 24 derniers mois. */
export const FENETRE_PARAMETRES_MOIS = 24;
/** Un poste dont la source la plus récente a plus de 2 ans : « repère ancien ». */
export const REPERE_ANCIEN_MOIS = 24;

export interface IndiceMensuel {
  /** AAAA-MM */
  mois: string;
  valeur: number;
}

const moisDe = (d: Date | string) => (typeof d === "string" ? d.slice(0, 7) : d.toISOString().slice(0, 7));
/** Nombre de mois (fractionnaire) entre deux dates. */
export function moisEntre(debut: Date, fin: Date): number {
  return (fin.getTime() - debut.getTime()) / (30.4375 * 86_400_000);
}
const indexMois = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/**
 * Valeur de l'indice pour un mois : la dernière valeur connue ≤ ce mois ; avant la première valeur, la première
 * ramenée au taux par défaut. Série vide : null (le taux par défaut s'applique seul).
 */
export function valeurIndice(indices: IndiceMensuel[], mois: string): number | null {
  if (!indices.length) return null;
  const tries = [...indices].filter((i) => i.valeur > 0).sort((a, b) => a.mois.localeCompare(b.mois));
  if (!tries.length) return null;
  let retenu: IndiceMensuel | null = null;
  for (const i of tries) if (i.mois <= mois) retenu = i;
  if (retenu) return retenu.valeur;
  const premier = tries[0];
  const ecart = indexMois(premier.mois) - indexMois(mois);
  return premier.valeur / Math.pow(1 + TAUX_ANNUEL_DEFAUT, ecart / 12);
}

/** Facteur qui ramène un prix daté en dollars d'aujourd'hui (≥ 0 ; 1 si la date est inconnue). */
export function facteurInflation(date: Date | null, maintenant: Date, indices: IndiceMensuel[]): { facteur: number; parDefaut: boolean } {
  if (!date) return { facteur: 1, parDefaut: false };
  const a = valeurIndice(indices, moisDe(date));
  const b = valeurIndice(indices, moisDe(maintenant));
  if (a && b) return { facteur: b / a, parDefaut: false };
  const mois = Math.max(0, moisEntre(date, maintenant));
  return { facteur: Math.pow(1 + TAUX_ANNUEL_DEFAUT, mois / 12), parDefaut: true };
}

/** Poids d'une donnée selon son âge (demi-vie de 18 mois) ; 0 au-delà de l'âge maximum. */
export function poidsRecence(date: Date | null, maintenant: Date, ageMaxMois = AGE_MAX_MOIS): number {
  if (!date) return 0.5;
  const age = Math.max(0, moisEntre(date, maintenant));
  if (age > ageMaxMois) return 0;
  return Math.pow(0.5, age / DEMI_VIE_MOIS);
}
