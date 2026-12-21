// Campagnes pub (Meta + Google) pour /marketing-analyse et sa page détail.
// Lectures seulement (AdEntity, AdInsight, AdInsightDetail) ; logique : lib/marketing/campagnes.ts.
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import {
  ajouter,
  alertesCampagne,
  avancement,
  lienPlateforme,
  metriquesVides,
  pasPour,
  ratios,
  serieParCases,
  statutAffiche,
  variantes,
  type Metriques,
  type Plateforme,
} from "@/lib/marketing/campagnes";

const JOUR_MS = 86_400_000;

function bornes(jours: number, maintenant = new Date()) {
  const auj = new Date(`${maintenant.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const debut = new Date(auj.getTime() - (jours - 1) * JOUR_MS);
  const debutPrec = new Date(debut.getTime() - jours * JOUR_MS);
  return { auj, debut, debutPrec };
}

/**
 * Comptes pub de l'organisation courante (liens directs), par integrationDe : Exemple = .env ; autre organisation =
 * SES liaisons ACTIVE (accès partenaire, lots I3 / I4) ; rien de lié = chaîne vide (aucun lien).
 */
export async function comptesPub(): Promise<{ meta: string; google: string }> {
  const orgId = await getOrgId();
  const [meta, google] = await Promise.all([integrationDe(orgId, "meta"), integrationDe(orgId, "google_ads")]);
  return {
    meta: (meta?.adAccountId ?? "").replace(/^act_/, ""),
    google: (google?.customerId ?? "").replace(/-/g, ""),
  };
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const versMetriques = (l: { spend: unknown; impressions: number; clicks: number; leads: number }): Metriques => ({
  depense: Number(l.spend) || 0,
  impressions: l.impressions,
  clics: l.clicks,
  leads: l.leads,
});

export interface CampagneListe extends Metriques {
  plateforme: Plateforme;
  id: string;
  nom: string;
  statut: { libelle: string; ton: ReturnType<typeof statutAffiche>["ton"] };
  budgetJour: number | null;
  budgetTotal: number | null;
  depenseTotale: number | null;
  precedent: Metriques;
  serie: number[];
  cpl: number | null;
  ctr: number | null;
  lien: string;
  /** Plan 16 phase 5 : budget presque épuisé, coût par lead doublé, active sans dépense (alertesCampagne). */
  alertes: string[];
}

export async function listeCampagnes(jours: number, authuserGoogle?: string | null) {
  const { db } = await prismaOrg();
  const { debut, debutPrec } = bornes(jours);
  const [entites, lignes, derniere] = await Promise.all([
    db.adEntity.findMany({ where: { level: "CAMPAIGN" } }),
    db.adInsight.findMany({ where: { date: { gte: debutPrec } }, select: { platform: true, campaignId: true, campaignName: true, date: true, spend: true, impressions: true, clicks: true, leads: true } }),
    db.adInsight.findFirst({ orderBy: { syncedAt: "desc" }, select: { syncedAt: true } }),
  ]);
  const comptes = await comptesPub();
  const pas = pasPour(jours);
  const cles = new Set([...entites.map((e) => `${e.platform}|${e.externalId}`), ...lignes.filter((l) => l.date >= debut).map((l) => `${l.platform}|${l.campaignId}`)]);
  const parEntite = new Map(entites.map((e) => [`${e.platform}|${e.externalId}`, e]));

  const campagnes: CampagneListe[] = [...cles].map((cle) => {
    const [plateforme, id] = cle.split("|") as [Plateforme, string];
    const e = parEntite.get(cle);
    const siennes = lignes.filter((l) => l.platform === plateforme && l.campaignId === id);
    const courant = metriquesVides();
    const precedent = metriquesVides();
    for (const l of siennes) ajouter(l.date >= debut ? courant : precedent, versMetriques(l));
    const r = ratios(courant);
    const { auj } = bornes(jours);
    const il2j = new Date(auj.getTime() - 2 * JOUR_MS);
    const statut = e ? statutAffiche(e) : { libelle: "—", ton: "autre" as const };
    const alertes = alertesCampagne({
      statutTon: statut.ton, budgetTotal: num(e?.lifetimeBudget), depenseTotale: num(e?.spendTotal), courant, precedent,
      depense2Jours: siennes.filter((l) => l.date >= il2j && l.date < auj).reduce((s, l) => s + (Number(l.spend) || 0), 0),
      aDejaDepense: siennes.some((l) => l.date < il2j && (Number(l.spend) || 0) > 0) || (num(e?.spendTotal) ?? 0) > 0,
    });
    return {
      plateforme,
      id,
      nom: e?.name || siennes.at(-1)?.campaignName || id,
      statut,
      alertes,
      budgetJour: num(e?.dailyBudget),
      budgetTotal: num(e?.lifetimeBudget),
      depenseTotale: num(e?.spendTotal),
      ...courant,
      precedent,
      serie: serieParCases(siennes, (l) => Number(l.spend) || 0, debut, jours, pas),
      cpl: r.cpl,
      ctr: r.ctr,
      lien: lienPlateforme({ plateforme, niveau: "CAMPAIGN", id, campaignId: id }, plateforme === "META" ? comptes.meta : comptes.google, plateforme === "GOOGLE" ? authuserGoogle : null),
    };
  });
  const enVue = (c: CampagneListe) => c.depense > 0 || c.impressions > 0 || c.statut.ton === "actif" || c.statut.ton === "probleme";
  const tri = (a: CampagneListe, b: CampagneListe) => b.depense - a.depense || Number(b.statut.ton === "actif") - Number(a.statut.ton === "actif");
  return {
    principales: campagnes.filter(enVue).sort(tri),
    autres: campagnes.filter((c) => !enVue(c)).sort((a, b) => (b.depenseTotale ?? 0) - (a.depenseTotale ?? 0)),
    pas,
    derniereSync: derniere?.syncedAt ?? null,
    aStructure: entites.length > 0,
  };
}

export async function detailCampagne(plateforme: Plateforme, id: string, jours: number, authuserGoogle?: string | null) {
  const { db } = await prismaOrg();
  const { auj, debut, debutPrec } = bornes(jours);
  const debut7 = new Date(auj.getTime() - 7 * JOUR_MS);
  const depuis = new Date(Math.min(debutPrec.getTime(), debut7.getTime()));
  const [entite, enfants, lignes, details, derniere] = await Promise.all([
    db.adEntity.findFirst({ where: { platform: plateforme, level: "CAMPAIGN", externalId: id } }),
    db.adEntity.findMany({ where: { platform: plateforme, campaignId: id, level: { in: ["ADSET", "AD"] } } }),
    db.adInsight.findMany({ where: { platform: plateforme, campaignId: id, date: { gte: depuis } }, orderBy: { date: "asc" } }),
    db.adInsightDetail.findMany({ where: { platform: plateforme, campaignId: id, date: { gte: debut } } }),
    db.adInsight.findFirst({ where: { platform: plateforme }, orderBy: { syncedAt: "desc" }, select: { syncedAt: true } }),
  ]);
  if (!entite && lignes.length === 0) return null;

  const courant = metriquesVides();
  const precedent = metriquesVides();
  let depense7j = 0;
  for (const l of lignes) {
    const m = versMetriques(l);
    if (l.date >= debut) ajouter(courant, m);
    else if (l.date >= debutPrec) ajouter(precedent, m);
    // 7 jours COMPLETS (aujourd'hui exclu : la journée n'est pas finie).
    if (l.date >= debut7 && l.date < auj) depense7j += m.depense;
  }
  const comptes = await comptesPub();
  const compte = plateforme === "META" ? comptes.meta : comptes.google;
  const authuser = plateforme === "GOOGLE" ? authuserGoogle : null;
  const pas = pasPour(jours);
  const dansPeriode = lignes.filter((l) => l.date >= debut);

  const ensembles = variantes(
    details.map((d) => ({ level: d.level === "AD" ? ("AD" as const) : ("ADSET" as const), externalId: d.externalId, adsetId: d.adsetId, ...versMetriques(d) })),
    enfants.map((e) => ({
      level: e.level === "AD" ? ("AD" as const) : ("ADSET" as const),
      externalId: e.externalId,
      adsetId: e.adsetId,
      name: e.name,
      status: e.status,
      effectiveStatus: e.effectiveStatus,
      thumbnailUrl: e.thumbnailUrl,
      creative: e.creative,
    })),
    courant,
  ).map((ens) => ({
    ...ens,
    lien: lienPlateforme({ plateforme, niveau: "ADSET", id: ens.id, campaignId: id }, compte, authuser),
    pubs: ens.pubs.map((p) => ({ ...p, lien: lienPlateforme({ plateforme, niveau: "AD", id: p.id, campaignId: id, adsetId: ens.id }, compte, authuser) })),
  }));
  const groupesElements = enfants.some((e) => e.level === "ADSET" && e.objective === "ASSET_GROUP");

  return {
    plateforme,
    id,
    nom: entite?.name || lignes.at(-1)?.campaignName || id,
    statut: entite ? statutAffiche(entite) : { libelle: "—", ton: "autre" as const },
    objectif: entite?.objective ?? null,
    debutDiffusion: entite?.startTime ?? null,
    finDiffusion: entite?.stopTime ?? null,
    budgetJour: num(entite?.dailyBudget),
    budgetTotal: num(entite?.lifetimeBudget),
    depenseTotale: num(entite?.spendTotal),
    avancement: avancement(
      { startTime: entite?.startTime ?? null, stopTime: entite?.stopTime ?? null, dailyBudget: num(entite?.dailyBudget), lifetimeBudget: num(entite?.lifetimeBudget), spendTotal: num(entite?.spendTotal) },
      depense7j,
    ),
    courant: { ...courant, ...ratios(courant) },
    precedent: { ...precedent, ...ratios(precedent) },
    serie: {
      debut,
      pas,
      depense: serieParCases(dansPeriode, (l) => Number(l.spend) || 0, debut, jours, pas),
      leads: serieParCases(dansPeriode, (l) => l.leads, debut, jours, pas),
    },
    ensembles,
    /** Libellés selon la plateforme : Google = groupes d'annonces / annonces (ou groupes d'éléments en Performance Max). */
    libelleEnsemble: plateforme === "META" ? "Ensemble de pubs" : groupesElements ? "Groupe d'éléments" : "Groupe d'annonces",
    libelleEnsembles: plateforme === "META" ? "ensembles de pubs" : groupesElements ? "groupes d'éléments" : "groupes d'annonces",
    libellePub: plateforme === "META" ? "Pub" : "Annonce",
    libellePubs: plateforme === "META" ? "pubs" : "annonces",
    lien: lienPlateforme({ plateforme, niveau: "CAMPAIGN", id, campaignId: id }, compte, authuser),
    derniereSync: derniere?.syncedAt ?? null,
    aDetail: details.length > 0 || enfants.length > 0,
  };
}

export type DetailCampagne = NonNullable<Awaited<ReturnType<typeof detailCampagne>>>;
