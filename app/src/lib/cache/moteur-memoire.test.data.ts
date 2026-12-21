import type { MoteurCache } from "./organisation";

/**
 * Moteur de cache EN MÉMOIRE pour les tests, même contrat qu'unstable_cache de Next 14 : clé = parties de clé,
 * valeur sérialisée en JSON (comme le cache de Next), invalidation par étiquette, exception = rien de gardé.
 */
export function moteurMemoire() {
  const entrees = new Map<string, { json: string; tags: string[] }>();
  let appels = 0;
  const moteur: MoteurCache = (fn, cle, options) => async () => {
    const k = cle.join("\u0000");
    const e = entrees.get(k);
    if (e) return JSON.parse(e.json);
    appels++;
    const v = await fn();
    entrees.set(k, { json: JSON.stringify(v), tags: options.tags });
    return JSON.parse(JSON.stringify(v));
  };
  const invalider = (tag: string) => {
    for (const [k, e] of entrees) if (e.tags.includes(tag)) entrees.delete(k);
  };
  return { moteur, invalider, entrees, calculs: () => appels };
}
