/**
 * Version de l'API Graph de Meta, UNE seule pour tout le CRM (Lead Ads, Insights, Conversions API, Pages).
 * v27.0 = version courante au 2026-11-21 (changelog Meta) ; v21.0, utilisée avant, expire le 2027-01-21.
 * META_GRAPH_VERSION (ex. « v25.0 ») permet de revenir en arrière sans rebâtir l'image.
 */
export const META_GRAPH_VERSION_DEFAUT = "v27.0";

export function versionGraph(env: Record<string, string | undefined> = process.env): string {
  const v = (env.META_GRAPH_VERSION ?? "").trim();
  return /^v\d{2}\.\d$/.test(v) ? v : META_GRAPH_VERSION_DEFAUT;
}

export const GRAPH = `https://graph.facebook.com/${versionGraph()}`;
