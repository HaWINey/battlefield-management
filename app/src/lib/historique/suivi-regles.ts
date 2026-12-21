/**
 * Suivi des valeurs acceptées (lot H5) — règles PURES. Une valeur acceptée au catalogue garde sa provenance
 * (ProvenanceHistorique). Quand sa source change, elle passe « à revoir » ; rien n'est modifié en silence au catalogue.
 */

/** Écart relatif (en %) au-delà duquel une nouvelle analyse remet une valeur acceptée « à revoir ». */
export const SEUIL_CHANGEMENT_PCT = 2;

/** Raisons affichées dans l'écran « valeurs à revoir ». */
export const RAISONS = {
  rejete: "un document source a été rejeté",
  rouvert: "un document source a été rouvert pour correction",
  corrige: "un document source a été corrigé",
  supprime: "un document source a été supprimé",
  version: "un document source a été marqué comme ancienne version",
  lotSupprime: "le lot d'un document source a été supprimé",
} as const;
export type RaisonSource = keyof typeof RAISONS;

/** Valeur comparable d'une proposition : un nombre (prix, taux, valeur de politique) ou une liste de textes (gabarit). */
export function valeurComparable(cibleType: string, valeurProposee: unknown): number | string[] | null {
  const p = (valeurProposee ?? {}) as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null);
  switch (cibleType) {
    case "PricingPolicy": return n(p.valeur);
    case "Material": return n(p.prixUnitaire);
    case "WorkTask": return n(p.tauxProduction);
    case "Assembly": return n(p.prixVenduUnitaire);
    case "GabaritSoumission": {
      if (Array.isArray(p.lignes)) return p.lignes.map(String);
      if (typeof p.valeur === "string") return [p.valeur];
      if (typeof p.valeur === "boolean") return [String(p.valeur)];
      return null;
    }
    default: return null;
  }
}

const fmt = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 4 });

/**
 * Compare la valeur acceptée et celle d'une nouvelle analyse (même clé). Renvoie la raison du changement, ou null si
 * la nouvelle analyse confirme la valeur (écart ≤ SEUIL_CHANGEMENT_PCT ; listes identiques à l'ordre près).
 */
export function changementValeur(cibleType: string, acceptee: unknown, nouvelle: unknown, seuilPct = SEUIL_CHANGEMENT_PCT): string | null {
  const a = valeurComparable(cibleType, acceptee);
  const b = valeurComparable(cibleType, nouvelle);
  if (a === null || b === null) return a === b ? null : "la nouvelle analyse propose une valeur différente";
  if (typeof a === "number" && typeof b === "number") {
    const base = Math.abs(a) > 1e-9 ? Math.abs(a) : 1;
    const ecart = (Math.abs(b - a) / base) * 100;
    if (ecart <= seuilPct) return null;
    return `la nouvelle analyse propose ${fmt(b)} au lieu de ${fmt(a)} (${b > a ? "+" : "−"}${fmt(Math.round(ecart * 10) / 10)} %)`;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const ca = [...a].sort().join("\n"), cb = [...b].sort().join("\n");
    if (ca === cb) return null;
    const ajoutes = b.filter((x) => !a.includes(x)).length, retires = a.filter((x) => !b.includes(x)).length;
    return `la nouvelle analyse change ce texte (${ajoutes} ligne(s) ajoutée(s), ${retires} retirée(s))`;
  }
  return "la nouvelle analyse propose une valeur différente";
}

/** Raison de plusieurs signalements successifs : la plus récente d'abord, sans doublon, bornée. */
export function cumulerRaison(ancienne: string | null, nouvelle: string): string {
  const parts = [nouvelle, ...(ancienne ? ancienne.split(" ; ") : [])].filter((x, i, t) => x && t.indexOf(x) === i);
  return parts.join(" ; ").slice(0, 500);
}

/** Clé de dédoublonnage « la plus récente acceptation par clé » : une valeur remplacée par une acceptation plus récente
 * de la même clé n'est plus comparée (elle ne vit plus au catalogue sous cette forme). */
export function plusRecentesParCle<T extends { cle: string | null; decideLe: Date | null; id: string }>(valeurs: T[]): T[] {
  const parCle = new Map<string, T>();
  const sansCle: T[] = [];
  for (const v of valeurs) {
    if (!v.cle) { sansCle.push(v); continue; }
    const x = parCle.get(v.cle);
    if (!x || (v.decideLe?.getTime() ?? 0) > (x.decideLe?.getTime() ?? 0)) parCle.set(v.cle, v);
  }
  return [...parCle.values(), ...sansCle];
}
