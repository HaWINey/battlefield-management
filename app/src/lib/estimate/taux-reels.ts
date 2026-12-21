/**
 * Taux RÉELS des chantiers terminés (lot 9, L9-01) — fonctions PURES, sans base de données (lecture : taux-reels-serveur.ts).
 *
 * Une observation = une tâche terminée sur un vrai projet (TaskProductivityObservation) : quantité posée ÷ heures-personne
 * pointées, ramenée aux conditions normales (taux normalisé). Le taux réel est celui de la calibration (proposerTaux :
 * 12 derniers mois, aberrants écartés, pondéré par les heures, au moins 3 observations) : la bibliothèque et l'éditeur
 * d'estimation montrent donc le même chiffre. Moins de 3 chantiers distincts = « peu de données ».
 */
import { proposerTaux } from "./calibration";

export interface ObservationReelle {
  workTaskCode: string;
  projectId: string;
  tauxNormalise: number;
  heuresPersonne: number;
  /** ISO */
  date: string;
}

export interface TauxReel {
  code: string;
  /** Unités par heure-personne ; null s'il n'y a pas assez d'observations (moins de 3 retenues). */
  tauxReel: number | null;
  /** Observations utilisables des 12 derniers mois. */
  observations: number;
  /** Chantiers (projets) distincts parmi ces observations. */
  projets: number;
  /** Date de la plus récente observation utilisable (AAAA-MM-JJ), null sans observation. */
  derniere: string | null;
  /** Moins de 3 chantiers, ou pas de taux : à prendre avec un grain de sel. */
  peuDeDonnees: boolean;
}

export const MIN_CHANTIERS = 3;
const UN_AN_MS = 365 * 86_400_000;

/** Taux réel d'UNE tâche à partir de ses observations (toutes du même code). */
export function tauxReelDe(code: string, obs: ObservationReelle[], maintenant: string): TauxReel {
  const limite = Date.parse(maintenant) - UN_AN_MS;
  const utiles = obs.filter((o) => o.workTaskCode === code && Date.parse(o.date) >= limite && o.tauxNormalise > 0 && o.heuresPersonne > 0);
  const p = proposerTaux(utiles.map((o) => ({ tauxNormalise: o.tauxNormalise, heuresPersonne: o.heuresPersonne, date: o.date })), maintenant);
  const projets = new Set(utiles.map((o) => o.projectId)).size;
  const derniere = utiles.reduce<string | null>((m, o) => (m === null || o.date > m ? o.date : m), null);
  return {
    code,
    tauxReel: p ? Math.round(p.taux * 100) / 100 : null,
    observations: utiles.length,
    projets,
    derniere: derniere ? derniere.slice(0, 10) : null,
    peuDeDonnees: !p || projets < MIN_CHANTIERS,
  };
}

/** Taux réels de toutes les tâches présentes dans les observations (clé = code de la tâche). */
export function calculerTauxReels(obs: ObservationReelle[], maintenant: string): Record<string, TauxReel> {
  const codes = [...new Set(obs.map((o) => o.workTaskCode))];
  return Object.fromEntries(codes.map((c) => [c, tauxReelDe(c, obs, maintenant)]));
}

/**
 * Couleur de la pastille : grise quand les données manquent, verte quand le réel va au moins aussi vite que le taux
 * utilisé (l'estimation n'est pas sous-évaluée), orange sinon (les chantiers vont moins vite que prévu).
 */
export function tonTauxReel(r: Pick<TauxReel, "tauxReel" | "peuDeDonnees">, tauxUtilise: number): "gris" | "vert" | "orange" {
  if (r.tauxReel === null || r.peuDeDonnees) return "gris";
  return r.tauxReel >= tauxUtilise ? "vert" : "orange";
}

/**
 * Heures-personne d'une ligne recalculées avec le taux réel : heures calculées (taux utilisé, facteurs compris) ×
 * taux utilisé ÷ taux réel. Arrondi au centième. Sert à « Utiliser le réel » (ajustement TACHE / heures de la ligne,
 * propre à CETTE estimation : la bibliothèque ne change pas).
 */
export function heuresAvecTauxReel(heuresCalculees: number, tauxUtilise: number, tauxReel: number): number | null {
  if (!(heuresCalculees >= 0) || !(tauxUtilise > 0) || !(tauxReel > 0)) return null;
  return Math.round(((heuresCalculees * tauxUtilise) / tauxReel) * 100) / 100;
}

/** Motif des ajustements posés par « Utiliser le réel » (reconnu par son début pour afficher « réel appliqué »). */
export const PREFIXE_MOTIF_REEL = "Taux réel des chantiers";
export const motifTauxReel = (taux: number, unite: string, projets: number) =>
  `${PREFIXE_MOTIF_REEL} : ${taux.toLocaleString("fr-CA", { maximumFractionDigits: 2 })} ${unite}/h (${projets} chantier${projets > 1 ? "s" : ""})`;
