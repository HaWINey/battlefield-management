// Campagnes pub (Meta + Google) : logique pure, testée (campagnes.test.ts).
// Lectures en base : server/campagnes-pub.ts. Synchro : meta-ads.ts / google-ads.ts.

export type Plateforme = "META" | "GOOGLE";
export type Ton = "actif" | "pause" | "termine" | "probleme" | "autre";

const JOUR_MS = 86_400_000;

export interface Metriques {
  depense: number;
  impressions: number;
  clics: number;
  leads: number;
}

export const metriquesVides = (): Metriques => ({ depense: 0, impressions: 0, clics: 0, leads: 0 });

export function ajouter(t: Metriques, l: { depense: number; impressions: number; clics: number; leads: number }): Metriques {
  t.depense += l.depense;
  t.impressions += l.impressions;
  t.clics += l.clics;
  t.leads += l.leads;
  return t;
}

const arrondi2 = (n: number) => Math.round(n * 100) / 100;

/** Ratios dérivés : CTR (%), coût par clic, coût par lead. null quand le dénominateur est nul. */
export function ratios(m: Metriques) {
  return {
    ctr: m.impressions > 0 ? Math.round((m.clics / m.impressions) * 1000) / 10 : null,
    cpc: m.clics > 0 ? arrondi2(m.depense / m.clics) : null,
    cpl: m.leads > 0 ? arrondi2(m.depense / m.leads) : null,
  };
}

// ── Statut ───────────────────────────────────────────────────────────────────

const PROBLEMES = new Set(["WITH_ISSUES", "DISAPPROVED", "NOT_ELIGIBLE", "MISCONFIGURED", "LIMITED"]);
const EXAMEN = new Set(["PENDING_REVIEW", "IN_PROCESS", "PENDING", "LEARNING"]);

/** Statut lisible d'une campagne / d'un ensemble / d'une pub, selon la plateforme. */
export function statutAffiche(
  e: { status: string; effectiveStatus?: string | null; stopTime?: Date | null },
  maintenant: Date = new Date(),
): { libelle: string; ton: Ton } {
  const s = e.status.toUpperCase();
  const eff = (e.effectiveStatus ?? "").toUpperCase();
  if (s === "REMOVED" || s === "DELETED" || eff === "REMOVED" || eff === "DELETED") return { libelle: "Supprimée", ton: "termine" };
  if (s === "ARCHIVED" || eff === "ARCHIVED") return { libelle: "Archivée", ton: "termine" };
  if (eff === "ENDED" || (e.stopTime && e.stopTime.getTime() < maintenant.getTime())) return { libelle: "Terminée", ton: "termine" };
  if (s === "PAUSED" || eff === "PAUSED") return { libelle: "En pause", ton: "pause" };
  if (eff === "CAMPAIGN_PAUSED") return { libelle: "Campagne en pause", ton: "pause" };
  if (eff === "ADSET_PAUSED") return { libelle: "Ensemble en pause", ton: "pause" };
  if (PROBLEMES.has(eff)) return { libelle: eff === "DISAPPROVED" ? "Refusée" : eff === "LIMITED" ? "Limitée" : "À corriger", ton: "probleme" };
  if (EXAMEN.has(eff)) return { libelle: eff === "LEARNING" ? "Apprentissage" : "En examen", ton: "actif" };
  if (s === "ACTIVE" || s === "ENABLED") return { libelle: "Active", ton: "actif" };
  return { libelle: e.status, ton: "autre" };
}

// ── Liens directs ────────────────────────────────────────────────────────────

export interface CibleLien {
  plateforme: Plateforme;
  niveau: "CAMPAIGN" | "ADSET" | "AD";
  id: string;
  campaignId: string;
  adsetId?: string | null;
}

/**
 * Lien vers l'élément dans le Gestionnaire de publicités Meta ou dans Google Ads.
 * compte = id du compte pub Meta (sans « act_ ») ou id client Google (chiffres seulement).
 * Google : `__e` choisit le compte client ; `authuser` le compte Google connecté.
 */
export function lienPlateforme(c: CibleLien, compte: string, authuser?: string | null): string {
  const id = compte.replace(/^act_/, "").replace(/-/g, "");
  if (c.plateforme === "META") {
    const base = "https://adsmanager.facebook.com/adsmanager/manage";
    const q = new URLSearchParams({ act: id });
    if (c.niveau === "CAMPAIGN") {
      q.set("selected_campaign_ids", c.id);
      return `${base}/adsets?${q}`;
    }
    if (c.niveau === "ADSET") {
      q.set("selected_campaign_ids", c.campaignId);
      q.set("selected_adset_ids", c.id);
      return `${base}/ads?${q}`;
    }
    q.set("selected_campaign_ids", c.campaignId);
    if (c.adsetId) q.set("selected_adset_ids", c.adsetId);
    q.set("selected_ad_ids", c.id);
    return `${base}/ads?${q}`;
  }
  const q = new URLSearchParams({ __e: id, campaignId: c.campaignId });
  if (authuser) q.set("authuser", authuser);
  if (c.niveau === "CAMPAIGN") return `https://ads.google.com/aw/adgroups?${q}`;
  if (c.adsetId || c.niveau === "ADSET") q.set("adGroupId", c.niveau === "ADSET" ? c.id : c.adsetId!);
  return `https://ads.google.com/aw/ads?${q}`;
}

// ── Séries par jour (mini-courbes, graphique) ────────────────────────────────

const jourUtc = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/**
 * Additionne des lignes datées en cases régulières de `pas` jours, de `debut` (inclus) sur `jours` jours.
 * Retourne une case par pas, dans l'ordre (la dernière contient aujourd'hui).
 */
export function serieParCases<T extends { date: Date }>(
  lignes: T[],
  valeur: (l: T) => number,
  debut: Date,
  jours: number,
  pas = 1,
): number[] {
  const n = Math.max(1, Math.ceil(jours / pas));
  const cases = new Array<number>(n).fill(0);
  const d0 = jourUtc(debut);
  for (const l of lignes) {
    const i = Math.floor((jourUtc(l.date) - d0) / JOUR_MS / pas);
    if (i >= 0 && i < n) cases[i] += valeur(l);
  }
  return cases.map(arrondi2);
}

/** Pas d'une mini-courbe selon la période : jour jusqu'à 90 j, semaine au-delà. */
export const pasPour = (jours: number) => (jours > 90 ? 7 : 1);

// ── Avancement (« où on en est ») ────────────────────────────────────────────

export interface Avancement {
  joursDiffusion: number | null;
  joursRestants: number | null;
  /** Dépensé depuis le début ÷ budget total (0-100+), si budget total. */
  pctBudget: number | null;
  /** Dépense moyenne des 7 derniers jours ÷ budget quotidien (0-100+), si budget quotidien. */
  pctRythme: number | null;
  moyenne7j: number;
}

export function avancement(
  c: { startTime: Date | null; stopTime: Date | null; dailyBudget: number | null; lifetimeBudget: number | null; spendTotal: number | null },
  depense7j: number,
  maintenant: Date = new Date(),
): Avancement {
  const t = maintenant.getTime();
  const joursDiffusion = c.startTime ? Math.max(1, Math.ceil((Math.min(t, c.stopTime?.getTime() ?? t) - c.startTime.getTime()) / JOUR_MS)) : null;
  const joursRestants = c.stopTime && c.stopTime.getTime() > t ? Math.ceil((c.stopTime.getTime() - t) / JOUR_MS) : null;
  const moyenne7j = arrondi2(depense7j / 7);
  return {
    joursDiffusion,
    joursRestants,
    pctBudget: c.lifetimeBudget && c.spendTotal !== null ? Math.round((c.spendTotal / c.lifetimeBudget) * 100) : null,
    pctRythme: c.dailyBudget ? Math.round((moyenne7j / c.dailyBudget) * 100) : null,
    moyenne7j,
  };
}

// ── Variantes (ensembles et pubs) ────────────────────────────────────────────

export interface LigneDetail {
  level: "ADSET" | "AD";
  externalId: string;
  adsetId: string | null;
  depense: number;
  impressions: number;
  clics: number;
  leads: number;
}

export interface EntiteVariante {
  level: "ADSET" | "AD";
  externalId: string;
  adsetId: string | null;
  name: string;
  status: string;
  effectiveStatus: string | null;
  thumbnailUrl?: string | null;
  creative?: unknown;
}

export interface Variante extends Metriques {
  id: string;
  nom: string;
  statut: { libelle: string; ton: Ton };
  /** Part de la dépense de la campagne sur la période (0-100). */
  part: number;
  ctr: number | null;
  cpc: number | null;
  cpl: number | null;
  alerte: string | null;
  miniature: string | null;
  texte: string | null;
}

export interface Ensemble extends Variante {
  pubs: Variante[];
}

/**
 * Badge sur une variante qui mange le budget sans rapporter :
 * - au moins 30 % de la dépense, au moins 15 $ et aucun lead ;
 * - ou un coût par lead plus de 2 fois celui de la campagne (dès 2 leads dans la campagne).
 */
export function alerteVariante(v: Metriques & { part: number }, campagne: Metriques): string | null {
  if (v.leads === 0 && v.part >= 30 && v.depense >= 15) return "Dépense sans lead";
  if (v.leads > 0 && campagne.leads >= 2) {
    const cpl = v.depense / v.leads;
    const moyen = campagne.depense / campagne.leads;
    if (cpl > 2 * moyen) return "Lead 2× plus cher";
  }
  return null;
}

function texteCreatif(c: unknown): string | null {
  if (!c || typeof c !== "object") return null;
  const o = c as { titre?: unknown; texte?: unknown; titres?: unknown; descriptions?: unknown };
  if (typeof o.titre === "string" && o.titre) return o.titre;
  // Annonce Google : son nom est déjà fait de ses titres → on montre la 1re description.
  if (Array.isArray(o.descriptions) && typeof o.descriptions[0] === "string" && o.descriptions[0]) return o.descriptions[0].slice(0, 120);
  if (Array.isArray(o.titres) && o.titres.length) return o.titres.filter((x) => typeof x === "string").slice(0, 3).join(" · ");
  if (typeof o.texte === "string" && o.texte) return o.texte.slice(0, 120);
  return null;
}

/**
 * Regroupe les métriques de la période par ensemble puis par pub, triés par dépense.
 * Lignes AD : additionnées dans leur ensemble. Lignes ADSET (Performance Max, sans pubs) : prises telles quelles.
 * Les entités sans dépense ni impression sur la période sont gardées si elles sont actives.
 */
export function variantes(lignes: LigneDetail[], entites: EntiteVariante[], campagne: Metriques): Ensemble[] {
  const parPub = new Map<string, Metriques & { adsetId: string | null }>();
  const parEnsemble = new Map<string, Metriques>();
  for (const l of lignes) {
    if (l.level === "AD") {
      const p = parPub.get(l.externalId) ?? { ...metriquesVides(), adsetId: l.adsetId };
      ajouter(p, l);
      parPub.set(l.externalId, p);
      if (l.adsetId) parEnsemble.set(l.adsetId, ajouter(parEnsemble.get(l.adsetId) ?? metriquesVides(), l));
    } else {
      parEnsemble.set(l.externalId, ajouter(parEnsemble.get(l.externalId) ?? metriquesVides(), l));
    }
  }
  const total = campagne.depense > 0 ? campagne.depense : [...parEnsemble.values()].reduce((s, m) => s + m.depense, 0);
  const fiche = (id: string, e: EntiteVariante | undefined, m: Metriques, nomDefaut: string): Variante => {
    const part = total > 0 ? Math.round((m.depense / total) * 1000) / 10 : 0;
    return {
      id,
      nom: e?.name || nomDefaut,
      statut: e ? statutAffiche(e) : { libelle: "—", ton: "autre" },
      ...m,
      part,
      ...ratios(m),
      alerte: alerteVariante({ ...m, part }, campagne),
      miniature: e?.thumbnailUrl ?? null,
      texte: texteCreatif(e?.creative),
    };
  };
  const entEns = new Map(entites.filter((e) => e.level === "ADSET").map((e) => [e.externalId, e]));
  const entPub = new Map(entites.filter((e) => e.level === "AD").map((e) => [e.externalId, e]));
  const actif = (e: EntiteVariante) => statutAffiche(e).ton === "actif";

  const idsEns = new Set([...parEnsemble.keys(), ...[...entEns.values()].filter(actif).map((e) => e.externalId)]);
  const ensembles: Ensemble[] = [...idsEns].map((id) => {
    const m = parEnsemble.get(id) ?? metriquesVides();
    const idsPubs = new Set([
      ...[...parPub.entries()].filter(([, p]) => p.adsetId === id).map(([k]) => k),
      ...[...entPub.values()].filter((e) => e.adsetId === id && actif(e)).map((e) => e.externalId),
    ]);
    const pubs = [...idsPubs]
      .map((pid) => {
        const p = parPub.get(pid);
        return fiche(pid, entPub.get(pid), p ? { depense: p.depense, impressions: p.impressions, clics: p.clics, leads: p.leads } : metriquesVides(), "Pub");
      })
      .sort((a, b) => b.depense - a.depense || b.impressions - a.impressions);
    return { ...fiche(id, entEns.get(id), m, "Ensemble"), pubs };
  });
  return ensembles.sort((a, b) => b.depense - a.depense || b.impressions - a.impressions);
}

// ── Alertes de campagne (plan 16, phase 5, 2026-12-13) ──────────────────────

export interface EntreeAlerteCampagne {
  statutTon: Ton;
  budgetTotal: number | null;
  depenseTotale: number | null;
  courant: Metriques;
  precedent: Metriques;
  /** Dépense des 2 derniers jours COMPLETS (hier, avant-hier). */
  depense2Jours: number;
  /** A déjà dépensé avant ces 2 jours (évite d'alerter une campagne qui vient d'être créée). */
  aDejaDepense: boolean;
}

/**
 * Alertes d'une campagne, en phrases courtes (vide = rien à signaler) :
 * budget total presque épuisé (90 %), coût par lead qui double par rapport à la période d'avant (3 leads au moins de
 * chaque côté), campagne active sans dépense depuis 2 jours (synchro, pub refusée, carte de paiement…).
 */
export function alertesCampagne(e: EntreeAlerteCampagne): string[] {
  const a: string[] = [];
  if (e.budgetTotal && e.budgetTotal > 0 && e.depenseTotale != null) {
    const part = e.depenseTotale / e.budgetTotal;
    if (part >= 0.9) a.push(part >= 1 ? "Budget total épuisé" : `Budget total presque épuisé (${Math.round(part * 100)} %)`);
  }
  if (e.courant.leads >= 3 && e.precedent.leads >= 3 && e.precedent.depense > 0) {
    const cpl = e.courant.depense / e.courant.leads;
    const avant = e.precedent.depense / e.precedent.leads;
    if (cpl >= 2 * avant) a.push(`Coût par lead doublé (${Math.round(avant)} $ → ${Math.round(cpl)} $)`);
  }
  if (e.statutTon === "actif" && e.aDejaDepense && e.depense2Jours === 0) a.push("Active, mais aucune dépense depuis 2 jours");
  return a;
}
