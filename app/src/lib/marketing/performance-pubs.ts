/**
 * Performance réelle des pubs Meta : dépense (Insights, table AdInsightDetail niveau AD) croisée avec le pipeline du
 * CRM (leads Meta reliés par Lead.metaAdId) → coût par lead, par RDV booké, par soumission, par contrat gagné, et
 * taux lead → RDV. Utilisé par la page /pubs et les outils MCP performance_pubs / leads_par_pub.
 *
 * Attribution : un lead compte pour la pub de son formulaire (metaAdId) et pour la période où il est ARRIVÉ ;
 * la dépense compte pour les jours de la période. « Étape atteinte » = étape actuelle OU déjà passée (événements de la
 * Conversions API pour le CRM, MetaCapiLog) OU un RDV fixé : un lead PERDU après sa soumission compte comme soumission.
 * Période : jours civils de Québec (L2A-36), mêmes choix que /marketing et /marketing-analyse (7, 30, 90, 365). Le coût
 * par lead de l'en-tête de /pubs vient du calcul unique lib/marketing/cout-par-lead.ts (coutParEtape) ; le tableau
 * par pub reste celui-ci (leads du formulaire de la pub).
 */
import { prismaOrg } from "@/lib/organisation/db";
import type { PrismaClient } from "@prisma/client";
import { touchesAttribuees, type ToucheLue } from "@/lib/marketing/touches";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { periodeGlissante } from "@/lib/rendement/periode";

export const PERIODES_PUBS = [7, 30, 90, 365] as const;
export const lirePeriodePubs = (v: unknown): number => {
  const n = Number(v);
  return n === 7 || n === 30 || n === 90 || n === 365 ? n : 30;
};

const APRES_RDV = new Set(["RDV_BOOKE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D", "SOUMISSION", "CORRECTION_SOUMISSION", "EN_ATTENTE", "GAGNE", "EN_COURS", "FINI"]);
const APRES_SOUMISSION = new Set(["SOUMISSION", "CORRECTION_SOUMISSION", "EN_ATTENTE", "GAGNE", "EN_COURS", "FINI"]);
const GAGNES = new Set(["GAGNE", "EN_COURS", "FINI"]);

/** Étapes atteintes par un lead (fonction pure, testée). `evenements` = libellés déjà envoyés/en file (MetaCapiLog). */
export function atteintes(stage: string, rdvAt: Date | null, evenements: string[]): { rdv: boolean; soumission: boolean; gagne: boolean } {
  const e = new Set(evenements);
  const gagne = GAGNES.has(stage) || e.has("Gagne") || e.has("En_cours") || e.has("Fini");
  const soumission = gagne || APRES_SOUMISSION.has(stage) || e.has("Soumission") || e.has("En_attente");
  const rdv = soumission || APRES_RDV.has(stage) || rdvAt != null || e.has("RDV_booke");
  return { rdv, soumission, gagne };
}

export const cout = (depense: number, n: number): number | null => (n > 0 ? Math.round((depense / n) * 100) / 100 : null);
export const tauxPct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export interface LignePub {
  adId: string;
  pub: string;
  campagne: string | null;
  ensemble: string | null;
  statut: string | null;
  depense: number;
  impressions: number;
  clics: number;
  /** Leads comptés par Meta (Insights) et leads arrivés dans le CRM. */
  leadsMeta: number;
  leads: number;
  rdv: number;
  soumissions: number;
  gagnes: number;
  perdus: number;
  coutParLead: number | null;
  coutParRdv: number | null;
  coutParSoumission: number | null;
  coutParContrat: number | null;
  tauxLeadRdv: number | null;
}

export interface LeadPourCalcul {
  metaAdId: string | null;
  metaAdName: string | null;
  metaCampaignName: string | null;
  stage: string;
  rdvAt: Date | null;
  evenements: string[];
}

export interface DepensePub {
  adId: string;
  campaignId: string;
  adsetId: string | null;
  depense: number;
  impressions: number;
  clics: number;
  leadsMeta: number;
}

/** Croisement (fonction pure, testée). */
export function calculerLignes(
  depenses: DepensePub[],
  leads: LeadPourCalcul[],
  noms: Map<string, { nom: string; statut?: string | null }>,
): LignePub[] {
  const lignes = new Map<string, LignePub>();
  const ligne = (adId: string, repli?: { pub?: string | null; campagne?: string | null }) => {
    let l = lignes.get(adId);
    if (!l) {
      l = {
        adId, pub: noms.get(adId)?.nom ?? repli?.pub ?? (adId === "" ? "Sans pub connue (organique ou ancien formulaire)" : `Pub ${adId}`),
        campagne: repli?.campagne ?? null, ensemble: null, statut: noms.get(adId)?.statut ?? null,
        depense: 0, impressions: 0, clics: 0, leadsMeta: 0, leads: 0, rdv: 0, soumissions: 0, gagnes: 0, perdus: 0,
        coutParLead: null, coutParRdv: null, coutParSoumission: null, coutParContrat: null, tauxLeadRdv: null,
      };
      lignes.set(adId, l);
    }
    return l;
  };
  for (const d of depenses) {
    const l = ligne(d.adId);
    l.depense += d.depense;
    l.impressions += d.impressions;
    l.clics += d.clics;
    l.leadsMeta += d.leadsMeta;
    if (!l.campagne) l.campagne = noms.get(d.campaignId)?.nom ?? null;
    if (!l.ensemble && d.adsetId) l.ensemble = noms.get(d.adsetId)?.nom ?? null;
  }
  for (const ld of leads) {
    const l = ligne(ld.metaAdId ?? "", { pub: ld.metaAdName, campagne: ld.metaCampaignName });
    l.leads++;
    const a = atteintes(ld.stage, ld.rdvAt, ld.evenements);
    if (a.rdv) l.rdv++;
    if (a.soumission) l.soumissions++;
    if (a.gagne) l.gagnes++;
    if (ld.stage === "PERDU") l.perdus++;
    if (!l.campagne && ld.metaCampaignName) l.campagne = ld.metaCampaignName;
  }
  for (const l of lignes.values()) {
    l.depense = Math.round(l.depense * 100) / 100;
    l.coutParLead = cout(l.depense, l.leads);
    l.coutParRdv = cout(l.depense, l.rdv);
    l.coutParSoumission = cout(l.depense, l.soumissions);
    l.coutParContrat = cout(l.depense, l.gagnes);
    l.tauxLeadRdv = tauxPct(l.rdv, l.leads);
  }
  return [...lignes.values()].sort((a, b) => b.depense - a.depense || b.leads - a.leads);
}

/**
 * Période des pubs : les `jours` jours civils de QUÉBEC qui finissent aujourd'hui (inclus), [debut, fin[ — la même
 * définition que la page Rendement (L7-03 : `periodeGlissante` de lib/rendement/periode.ts).
 */
export function periodePubs(jours: number, maintenant = new Date()): { debut: Date; fin: Date } {
  const p = periodeGlissante(jours, maintenant);
  return { debut: p.debut, fin: p.fin };
}

/** Début de la période : minuit, HEURE DE QUÉBEC, du premier des `jours` jours civils qui finissent aujourd'hui (inclus). */
export function debutPeriode(jours: number, maintenant = new Date()): Date {
  return periodePubs(jours, maintenant).debut;
}

/** Jour civil de Québec d'un instant, au format des colonnes @db.Date (minuit UTC) : AdInsight / AdInsightDetail.date. */
export function jourCivil(d: Date): Date {
  const q = partiesQuebec(d);
  return new Date(Date.UTC(q.annee, q.mois - 1, q.jour));
}

export interface PerformancePubs {
  jours: number;
  depuis: string;
  derniereSynchro: string | null;
  total: Omit<LignePub, "adId" | "pub" | "campagne" | "ensemble" | "statut">;
  pubs: LignePub[];
}

/** Dernière touche de la période par lead, gardée si elle vient d'une pub Meta (pub connue ou Lead Ads). Au mieux. */
async function touchesPubMeta(db: PrismaClient, debut: Date, fin: Date): Promise<Map<string, ToucheLue>> {
  const toutes = await touchesAttribuees(db, debut, fin).catch(() => new Map<string, ToucheLue>());
  return new Map([...toutes].filter(([, t]) => !!t.metaAdId || /meta_lead_ads/.test(t.canal ?? "")));
}

/** Pub d'un lead pour le calcul par pub : celle de sa touche si elle est connue (code pur). */
export function avecPubDeLaTouche<T extends { metaAdId: string | null; metaAdName: string | null; metaCampaignName: string | null }>(
  l: T,
  t: Pick<ToucheLue, "metaAdId"> | undefined,
): T {
  if (!t?.metaAdId || t.metaAdId === l.metaAdId) return l;
  // Autre pub que celle d'origine : son nom viendra de la structure synchronisée (AdEntity).
  return { ...l, metaAdId: t.metaAdId, metaAdName: null, metaCampaignName: null };
}

/**
 * Lecture (organisation en cours) + calcul. `periode` (facultatif) : période exacte [debut, fin[ en jours de Québec
 * (page Rendement) ; sinon les `jours` derniers jours de Québec, aujourd'hui inclus.
 */
export async function performancePubs(jours: number, maintenant = new Date(), periode?: { debut: Date; fin: Date }): Promise<PerformancePubs> {
  const { db } = await prismaOrg();
  const { debut: depuis, fin } = periode ?? periodePubs(jours, maintenant);
  // L2A-37 : un lead compte pour la pub de sa dernière touche de la période (même s'il était déjà dans le CRM).
  const touchesMeta = await touchesPubMeta(db, depuis, fin);
  const [details, leads, entites, synchro] = await Promise.all([
    db.adInsightDetail.findMany({
      // Colonne @db.Date : jours de Québec [premier jour, lendemain du dernier jour[.
      where: { platform: "META", level: "AD", date: { gte: jourCivil(depuis), lt: jourCivil(fin) } },
      select: { externalId: true, campaignId: true, adsetId: true, spend: true, impressions: true, clicks: true, leads: true },
    }),
    db.lead.findMany({
      where: { OR: [{ metaLeadId: { not: null }, createdAt: { gte: depuis, lt: fin }, touches: { none: {} } }, ...(touchesMeta.size ? [{ id: { in: [...touchesMeta.keys()] } }] : [])] },
      select: { id: true, metaAdId: true, metaAdName: true, metaCampaignName: true, stage: true, rdvAt: true, metaCapiLogs: { select: { eventName: true } } },
    }),
    db.adEntity.findMany({ where: { platform: "META" }, select: { externalId: true, name: true, effectiveStatus: true, status: true } }),
    db.adInsightDetail.findFirst({ where: { platform: "META" }, orderBy: { syncedAt: "desc" }, select: { syncedAt: true } }),
  ]);
  const noms = new Map(entites.map((e) => [e.externalId, { nom: e.name, statut: e.effectiveStatus ?? e.status }]));
  const pubs = calculerLignes(
    details.map((d) => ({ adId: d.externalId, campaignId: d.campaignId, adsetId: d.adsetId, depense: Number(d.spend), impressions: d.impressions, clics: d.clicks, leadsMeta: d.leads })),
    leads.map((l) => ({ ...avecPubDeLaTouche(l, touchesMeta.get(l.id)), stage: String(l.stage), evenements: l.metaCapiLogs.map((x) => x.eventName) })),
    noms,
  );
  const s = (k: "depense" | "impressions" | "clics" | "leadsMeta" | "leads" | "rdv" | "soumissions" | "gagnes" | "perdus") => pubs.reduce((t, p) => t + p[k], 0);
  const depense = Math.round(s("depense") * 100) / 100;
  const total = {
    depense, impressions: s("impressions"), clics: s("clics"), leadsMeta: s("leadsMeta"), leads: s("leads"), rdv: s("rdv"),
    soumissions: s("soumissions"), gagnes: s("gagnes"), perdus: s("perdus"),
    coutParLead: cout(depense, s("leads")), coutParRdv: cout(depense, s("rdv")), coutParSoumission: cout(depense, s("soumissions")),
    coutParContrat: cout(depense, s("gagnes")), tauxLeadRdv: tauxPct(s("rdv"), s("leads")),
  };
  return { jours, depuis: jourCivil(depuis).toISOString().slice(0, 10), derniereSynchro: synchro?.syncedAt.toISOString() ?? null, total, pubs };
}

/** Leads d'une pub (adId vide = leads Meta sans pub connue) sur la période, avec étape et réponses au formulaire. */
export async function leadsParPub(adId: string, jours: number, maintenant = new Date()) {
  const { db } = await prismaOrg();
  const depuis = debutPeriode(jours, maintenant);
  // L2A-37 : leads dont la dernière touche de la période vient de cette pub, plus les anciens leads Meta sans touche.
  const touchesMeta = await touchesPubMeta(db, depuis, maintenant);
  const parTouche = [...touchesMeta.values()].filter((t) => (adId ? t.metaAdId === adId : !t.metaAdId)).map((t) => t.leadId);
  const leads = await db.lead.findMany({
    where: {
      OR: [
        { metaLeadId: { not: null }, createdAt: { gte: depuis }, metaAdId: adId ? adId : null, touches: { none: {} } },
        ...(parTouche.length ? [{ id: { in: parTouche } }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, title: true, stage: true, createdAt: true, rdvAt: true, city: true, metaAdName: true, metaCampaignName: true,
      metaFormName: true, qualificationData: true, metaCapiLogs: { select: { eventName: true, statut: true, eventTime: true }, orderBy: { eventTime: "asc" } },
    },
  });
  return leads.map((l) => {
    const q = (l.qualificationData ?? {}) as Record<string, unknown>;
    return {
      id: l.id, nom: l.title, etape: l.stage, arrive: l.createdAt.toISOString(), rdv: l.rdvAt?.toISOString() ?? null, ville: l.city,
      pub: l.metaAdName, campagne: l.metaCampaignName, formulaire: l.metaFormName,
      reponses: (q.meta_reponses ?? {}) as Record<string, string>,
      envoisMeta: l.metaCapiLogs.map((e) => ({ evenement: e.eventName, statut: e.statut, moment: e.eventTime.toISOString() })),
    };
  });
}

/** Derniers envois à Meta (journal MetaCapiLog) + compte par statut. Jamais le jeton (il n'y est jamais écrit). */
export async function statutCapi(limite = 30) {
  const { db } = await prismaOrg();
  const { configCapiCrm, ETAPES_CAPI } = await import("@/lib/marketing/capi-crm");
  const cfg = configCapiCrm();
  const [parStatut, derniers, erreurs] = await Promise.all([
    db.metaCapiLog.groupBy({ by: ["statut"], _count: { _all: true } }),
    db.metaCapiLog.findMany({ orderBy: { createdAt: "desc" }, take: limite, include: { lead: { select: { title: true } } } }),
    db.metaCapiLog.findMany({ where: { statut: "ECHEC" }, orderBy: { createdAt: "desc" }, take: 10, include: { lead: { select: { title: true } } } }),
  ]);
  const forme = (e: (typeof derniers)[number]) => ({
    lead: e.lead.title, leadId: e.leadId, etape: e.stage, evenement: e.eventName, moment: e.eventTime.toISOString(), statut: e.statut,
    essais: e.essais, http: e.httpStatus, reponse: e.reponse?.slice(0, 300) ?? null, test: e.test, origine: e.origine,
    envoye: e.envoyeAt?.toISOString() ?? null,
  });
  return {
    etat: !cfg.actif ? "coupé (META_CAPI_ENABLED n'est pas true)" : !cfg.datasetId || !cfg.token ? "incomplet (dataset ou jeton manquant)" : cfg.testCode ? "actif — MODE TEST (test_event_code)" : "actif",
    dataset: cfg.datasetId,
    evenementsParEtape: ETAPES_CAPI,
    parStatut: Object.fromEntries(parStatut.map((p) => [p.statut, p._count._all])),
    derniers: derniers.map(forme),
    erreurs: erreurs.map(forme),
  };
}
