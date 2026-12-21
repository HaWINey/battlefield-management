/**
 * L10-09 — Worker : moins de requêtes « à vide ».
 *
 * /api/worker/poll passe toutes les 30 s ; ses tâches « une fois par jour / par heure / par créneau » lisaient la base à
 * CHAQUE passage pour savoir si c'était leur heure (≈ 40 requêtes × 2 880 passages par jour). Elles ne sont plus
 * appelées qu'une fois par intervalle (mémoire du processus) : la base reste la source de vérité au moment d'agir
 * (chaque tâche garde sa propre clé « déjà fait aujourd'hui / cette heure », idempotente). Au démarrage la mémoire est
 * vide → toutes les tâches passent au premier appel. Une tâche qui lève une erreur est réessayée au passage suivant
 * (comme avant). Aucune tâche n'attend plus que son intervalle (au plus quelques minutes, jamais une heure).
 */
import { mesurer } from "@/lib/perf/mesure";

const derniers = new Map<string, number>();

/** Vrai si la tâche peut passer maintenant (dernier passage réussi il y a au moins `intervalleMs`). Fonction pure sur la mémoire. */
export function estDue(cle: string, intervalleMs: number, maintenant: number = Date.now()): boolean {
  const d = derniers.get(cle);
  return d === undefined || maintenant - d >= intervalleMs || maintenant < d;
}

/**
 * Exécute fn si la tâche est due (sinon rien, `undefined`). Le passage est noté AVANT l'appel (deux passages qui se
 * chevauchent n'appellent pas deux fois) et oublié si fn lève (réessai au passage suivant). Durée mesurée
 * (« [perf] tâche lente » au-delà du seuil).
 */
export async function espacer<T>(cle: string, intervalleMs: number, fn: () => Promise<T>, maintenant: number = Date.now()): Promise<T | undefined> {
  if (!estDue(cle, intervalleMs, maintenant)) return undefined;
  const precedent = derniers.get(cle);
  derniers.set(cle, maintenant);
  try {
    return await mesurer("tache", cle, fn);
  } catch (e) {
    if (precedent === undefined) derniers.delete(cle);
    else derniers.set(cle, precedent);
    throw e;
  }
}

/** Tests seulement. */
export function oublierEspacements(): void {
  derniers.clear();
}
