/**
 * Statistiques des réseaux sociaux (données de l'instance Postiz auto-hébergée) — calculs PURS.
 *
 * Postiz renvoie, par canal, une liste de séries { label, data: [{ date, total }] } :
 *  - série quotidienne (plusieurs points) → on la cumule (ou on en fait la moyenne pour un taux) ;
 *  - un seul point → valeur globale de la période (ex. Likes Instagram) ou état du compte (TikTok).
 * Son « percentageChange » est inutilisable (toujours 5) : la comparaison est recalculée ici en
 * demandant deux fois la période quand l'historique du réseau le permet.
 */

export interface SerieBrute {
  label: string;
  data: { date: string; total: string | number | null }[];
}

export interface Indicateur {
  cle: string;
  nom: string;
  valeur: number | null;
  /** Même indicateur sur la période précédente (null si le réseau ne garde pas assez d'historique). */
  precedent: number | null;
  /** Points quotidiens de la période courante (vide si valeur globale). */
  points: { date: string; total: number }[];
  /** Un taux (moyenne) plutôt qu'un cumul. */
  taux: boolean;
  principal: boolean;
}

/** Historique maximal accepté par chaque réseau (jours). 0 = état du compte seulement. */
export const HISTORIQUE_MAX: Record<string, number> = {
  facebook: 90,
  instagram: 30,
  "instagram-standalone": 30,
  linkedin: 365,
  "linkedin-page": 365,
  tiktok: 0,
};

export const NOMS_RESEAUX: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  "instagram-standalone": "Instagram",
  linkedin: "LinkedIn",
  "linkedin-page": "LinkedIn",
  tiktok: "TikTok",
};

interface DefIndicateur {
  nom: string;
  taux?: boolean;
  principal?: boolean;
}

/** Libellés Postiz → français. Les indicateurs inconnus gardent leur libellé d'origine. */
const LIBELLES: Record<string, DefIndicateur> = {
  // Facebook
  "Page Impressions": { nom: "Impressions", principal: true },
  "Media views": { nom: "Vues des médias" },
  "Posts Engagement": { nom: "Interactions" },
  "Page followers": { nom: "Nouveaux abonnés" },
  // Instagram
  Reach: { nom: "Portée", principal: true },
  Likes: { nom: "J'aime" },
  Views: { nom: "Vues" },
  Comments: { nom: "Commentaires" },
  Shares: { nom: "Partages" },
  Saves: { nom: "Enregistrements" },
  Replies: { nom: "Réponses" },
  // LinkedIn
  "Page Views": { nom: "Vues de la page", principal: true },
  Clicks: { nom: "Clics" },
  Engagement: { nom: "Taux d'engagement", taux: true },
  "Organic Followers": { nom: "Nouveaux abonnés" },
  "Paid Followers": { nom: "Abonnés payés" },
  // TikTok (état du compte)
  Followers: { nom: "Abonnés", principal: true },
  Following: { nom: "Abonnements" },
  "Total Likes": { nom: "J'aime (total)" },
  Videos: { nom: "Vidéos" },
  "Recent Likes": { nom: "J'aime récents" },
  "Recent Comments": { nom: "Commentaires récents" },
  "Recent Shares": { nom: "Partages récents" },
};

/**
 * Jours à demander à Postiz pour une période : `effectif` = période réellement couverte
 * (bornée par l'historique du réseau), `demande` = 2× quand on peut comparer.
 */
export function joursPourReseau(reseau: string, jours: number): { demande: number; effectif: number; comparable: boolean; borne: boolean } {
  const max = HISTORIQUE_MAX[reseau] ?? 90;
  if (max === 0) return { demande: 7, effectif: 0, comparable: false, borne: false };
  const effectif = Math.min(jours, max);
  const comparable = effectif * 2 <= max;
  return { demande: comparable ? effectif * 2 : effectif, effectif, comparable, borne: effectif < jours };
}

const nombre = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const agreger = (pts: { total: number }[], taux: boolean): number | null => {
  if (pts.length === 0) return null;
  const s = pts.reduce((a, p) => a + p.total, 0);
  return taux ? s / pts.length : s;
};

/** Résume une série Postiz sur la période courante (et la précédente si `comparable`). */
export function resumerSerie(serie: SerieBrute, effectif: number, comparable: boolean): Indicateur {
  const def = LIBELLES[serie.label] ?? { nom: serie.label };
  const taux = Boolean(def.taux);
  const pts = (serie.data ?? [])
    .map((p) => ({ date: String(p.date), total: nombre(p.total) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const base = { cle: serie.label, nom: def.nom, taux, principal: Boolean(def.principal) };
  if (pts.length <= 1) return { ...base, valeur: pts[0]?.total ?? null, precedent: null, points: [] };
  // Série quotidienne : les `effectif` derniers jours = période courante, le reste = précédente.
  const coupe = comparable && effectif > 0 && pts.length > effectif ? pts.length - effectif : 0;
  const courant = pts.slice(coupe);
  const prec = coupe > 0 ? pts.slice(0, coupe) : [];
  return { ...base, valeur: agreger(courant, taux), precedent: prec.length ? agreger(prec, taux) : null, points: courant };
}

/** Tous les indicateurs d'un canal, l'indicateur principal en premier. */
export function resumerCanal(series: SerieBrute[], effectif: number, comparable: boolean): Indicateur[] {
  return (Array.isArray(series) ? series : [])
    .filter((s) => s && typeof s.label === "string")
    .map((s) => resumerSerie(s, effectif, comparable))
    .sort((a, b) => Number(b.principal) - Number(a.principal));
}

export type EtatPublication = "QUEUE" | "PUBLISHED" | "ERROR" | "DRAFT" | string;

/** Compte des publications d'un canal dans la période. */
export function compterPublications(posts: { state: EtatPublication }[]): { publiees: number; planifiees: number; echecs: number } {
  let publiees = 0, planifiees = 0, echecs = 0;
  for (const p of posts) {
    if (p.state === "PUBLISHED") publiees++;
    else if (p.state === "QUEUE") planifiees++;
    else if (p.state === "ERROR") echecs++;
  }
  return { publiees, planifiees, echecs };
}

/** Types d'actions Meta comptés comme « lead » (formulaire Lead Ads, pixel, conversions). */
const ACTIONS_LEAD = new Set([
  "lead",
  "onsite_conversion.lead_grouped",
  "offsite_conversion.fb_pixel_lead",
  "onsite_web_lead",
]);

/**
 * Leads d'une ligne d'insights Meta. Meta répète le même lead sous plusieurs types :
 * on prend le PLUS GRAND des types reconnus (jamais la somme, qui doublerait).
 */
export function leadsMeta(actions: { action_type: string; value: string | number }[] | undefined): number {
  let max = 0;
  for (const a of actions ?? []) {
    if (!ACTIONS_LEAD.has(a.action_type)) continue;
    const v = nombre(a.value);
    if (v > max) max = v;
  }
  return max;
}
