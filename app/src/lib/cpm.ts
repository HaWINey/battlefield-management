// Chemin critique (CPM) simplifié, basé sur les jours ouvrables.
import { businessDaysBetween } from "@/lib/planning";

export interface CpmTask {
  id: string;
  dateDebut: string | Date;
  dateFin: string | Date;
}

export interface CpmDep {
  predecessorId: string;
  successorId: string;
}

/**
 * Retourne l'ensemble des tâches critiques (float ≈ 0).
 * Heuristique : une tâche est critique si elle est sur le plus long chemin
 * (sa fin au plus tôt = fin au plus tard du projet sur sa branche).
 */
export function criticalTaskIds(tasks: CpmTask[], deps: CpmDep[]): Set<string> {
  if (tasks.length === 0) return new Set();

  const duration = new Map<string, number>();
  for (const t of tasks) {
    duration.set(t.id, businessDaysBetween(new Date(t.dateDebut), new Date(t.dateFin)));
  }

  const successors = new Map<string, string[]>();
  const predecessors = new Map<string, string[]>();
  for (const t of tasks) {
    successors.set(t.id, []);
    predecessors.set(t.id, []);
  }
  for (const d of deps) {
    if (successors.has(d.predecessorId)) successors.get(d.predecessorId)!.push(d.successorId);
    if (predecessors.has(d.successorId)) predecessors.get(d.successorId)!.push(d.predecessorId);
  }

  // Passe avant : early finish (en cumul de durées le long des chaînes).
  const earlyFinish = new Map<string, number>();
  const visiting = new Set<string>();
  function ef(id: string): number {
    if (earlyFinish.has(id)) return earlyFinish.get(id)!;
    if (visiting.has(id)) return duration.get(id) ?? 0; // cycle guard
    visiting.add(id);
    const preds = predecessors.get(id) ?? [];
    const maxPred = preds.length ? Math.max(...preds.map((p) => ef(p))) : 0;
    const value = maxPred + (duration.get(id) ?? 0);
    earlyFinish.set(id, value);
    visiting.delete(id);
    return value;
  }
  for (const t of tasks) ef(t.id);

  const projectEnd = Math.max(...Array.from(earlyFinish.values()));

  // Passe arrière : late finish.
  const lateFinish = new Map<string, number>();
  const visiting2 = new Set<string>();
  function lf(id: string): number {
    if (lateFinish.has(id)) return lateFinish.get(id)!;
    if (visiting2.has(id)) return projectEnd;
    visiting2.add(id);
    const succs = successors.get(id) ?? [];
    const value = succs.length
      ? Math.min(...succs.map((s) => lf(s) - (duration.get(s) ?? 0)))
      : projectEnd;
    lateFinish.set(id, value);
    visiting2.delete(id);
    return value;
  }
  for (const t of tasks) lf(t.id);

  const critical = new Set<string>();
  for (const t of tasks) {
    const slack = (lateFinish.get(t.id) ?? 0) - (earlyFinish.get(t.id) ?? 0);
    if (Math.abs(slack) < 0.5) critical.add(t.id);
  }
  return critical;
}

/**
 * Le lien `pred → succ` fermerait-il une boucle ? Oui si `pred` est déjà atteignable depuis `succ` en suivant les
 * dépendances existantes (ou si c'est la même tâche). Renvoie la chaîne trouvée `succ → … → pred` (ids), sinon null.
 * Fonction PURE (L2B-03) : une boucle faisait tourner la cascade des dates jusqu'à sa limite (dates qui sautent d'années).
 */
export function creeraitUneBoucle(deps: CpmDep[], pred: string, succ: string): string[] | null {
  if (pred === succ) return [pred];
  const suivants = new Map<string, string[]>();
  for (const d of deps) {
    const l = suivants.get(d.predecessorId);
    if (l) l.push(d.successorId);
    else suivants.set(d.predecessorId, [d.successorId]);
  }
  // Parcours en largeur depuis `succ`, en gardant d'où l'on vient pour rendre la chaîne.
  const venuDe = new Map<string, string | null>([[succ, null]]);
  const file = [succ];
  while (file.length) {
    const id = file.shift()!;
    if (id === pred) {
      const chaine: string[] = [];
      for (let x: string | null = id; x != null; x = venuDe.get(x) ?? null) chaine.unshift(x);
      return chaine;
    }
    for (const s of suivants.get(id) ?? []) {
      if (!venuDe.has(s)) {
        venuDe.set(s, id);
        file.push(s);
      }
    }
  }
  return null;
}
