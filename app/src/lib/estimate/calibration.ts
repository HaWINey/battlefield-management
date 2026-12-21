/**
 * Calibration des taux de production (plan 12, R36–R39) — fonctions PURES.
 * Observation = une tâche terminée sur un vrai projet : quantité réalisée / heures-personne pointées.
 */

export interface FacteurChoix { code: string; categoriesTaches: string[]; choix: { valeur: string; multiplicateur: number }[] }

/**
 * Multiplicateur des facteurs rencontrés (« ACCES:difficile ») pour une catégorie de tâche. Un accès difficile
 * ralentit (heures × 1,3) : le taux observé × 1,3 donne le taux en conditions normales.
 */
export function multiplicateurRencontre(facteurs: string[], categorie: string, catalogue: FacteurChoix[]): number {
  let m = 1;
  for (const f of facteurs) {
    const [code, valeur] = f.split(":");
    const fc = catalogue.find((x) => x.code === code);
    if (!fc || (fc.categoriesTaches.length && !fc.categoriesTaches.includes(categorie))) continue;
    m *= fc.choix.find((c) => c.valeur === valeur)?.multiplicateur ?? 1;
  }
  return m;
}

/** R36 — Observation d'une tâche terminée ; null si inutilisable (aucune heure ou quantité). */
export function observation(quantite: number, heuresPersonne: number, multiplicateur: number): { tauxObserve: number; tauxNormalise: number } | null {
  if (!(quantite > 0) || !(heuresPersonne > 0)) return null;
  const tauxObserve = quantite / heuresPersonne;
  return { tauxObserve: r4(tauxObserve), tauxNormalise: r4(tauxObserve * (multiplicateur > 0 ? multiplicateur : 1)) };
}

const r4 = (x: number) => Math.round(x * 10000) / 10000;

function quartile(tries: number[], q: number): number {
  const pos = (tries.length - 1) * q;
  const bas = Math.floor(pos), haut = Math.ceil(pos);
  return tries[bas] + (tries[haut] - tries[bas]) * (pos - bas);
}

export interface ObservationCalibration { tauxNormalise: number; heuresPersonne: number; date: string }

/**
 * R37 — Taux proposé : moyenne des taux normalisés pondérée par les heures, sur les 12 derniers mois, sans les
 * valeurs aberrantes (hors 1,5 × écart interquartile). Au moins 3 observations retenues, sinon null.
 */
export function proposerTaux(observations: ObservationCalibration[], maintenant: string, minimum = 3): { taux: number; retenues: number; ecartees: number } | null {
  const limite = Date.parse(maintenant) - 365 * 86_400_000;
  const recentes = observations.filter((o) => Date.parse(o.date) >= limite && o.tauxNormalise > 0 && o.heuresPersonne > 0);
  let retenues = recentes;
  if (recentes.length >= 4) {
    const tries = recentes.map((o) => o.tauxNormalise).sort((a, b) => a - b);
    const q1 = quartile(tries, 0.25), q3 = quartile(tries, 0.75), iqr = q3 - q1;
    retenues = recentes.filter((o) => o.tauxNormalise >= q1 - 1.5 * iqr && o.tauxNormalise <= q3 + 1.5 * iqr);
  }
  if (retenues.length < minimum) return null;
  const heures = retenues.reduce((s, o) => s + o.heuresPersonne, 0);
  return { taux: r4(retenues.reduce((s, o) => s + o.tauxNormalise * o.heuresPersonne, 0) / heures), retenues: retenues.length, ecartees: recentes.length - retenues.length };
}

/** R39 — Précision : écart moyen (en %) des heures réelles par rapport aux heures prévues. Positif = sous-estimé. */
export function precision(obs: { heuresPersonne: number; heuresPrevues: number | null }[]): { ecartMoyenPct: number; n: number } | null {
  const v = obs.filter((o) => o.heuresPrevues && o.heuresPrevues > 0);
  if (!v.length) return null;
  const moy = v.reduce((s, o) => s + (o.heuresPersonne - o.heuresPrevues!) / o.heuresPrevues!, 0) / v.length;
  return { ecartMoyenPct: Math.round(moy * 1000) / 10, n: v.length };
}
