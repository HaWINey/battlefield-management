/**
 * UN SEUL calcul du coût par lead (L2A-36) pour /marketing, /marketing-analyse et /pubs (et leurs outils MCP).
 * Depuis la passe 15 : `coutParEtape` (en-têtes de /marketing et /pubs, MCP) lit la cohorte de la page Rendement
 * (voir sa doc) ; les lignes ci-dessous décrivent `leadsAttribues` / `calculerCoutParEtape`, encore utilisés par
 * /marketing-analyse et l'onglet Publicité.
 *
 *   coût par lead = dépense de la période ÷ leads CRM attribués à une source payante arrivés dans la période
 *   (même chose ÷ RDV, ÷ contrats).
 *
 * - Période : jours civils de QUÉBEC (`periodeQuebec`), jamais minuit UTC ; choix 7, 30, 90, 365.
 * - Dépense : pubs Meta et Google Ads (AdInsight, jours de la période), leads ACHETÉS (prix payé, qualificationData.cout_lead
 *   des leads SoumissionRénovation arrivés dans la période) et commissions du PORTE-À-PORTE calculées dans la période (L2A-35).
 * - Leads : `leadsAttribues` (une source par lead, lib/marketing/entonnoir.ts sourceDuLead), prospection exclue.
 *   ⚠️ Point de branchement de l'attribution par contact (LeadTouche, L2A-37) : seule cette fonction choisit les leads.
 * - Étapes atteintes : même règle que /pubs (`atteintes` : étape actuelle, déjà passée selon la Conversions API, ou RDV fixé).
 * Les leads « déclarés » par Meta / Google restent un chiffre secondaire affiché tel quel par les pages, jamais ce calcul.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { sourceDePlateforme, sourceDuLead, type Source } from "@/lib/marketing/entonnoir";
import { atteintes, cout, debutPeriode, jourCivil } from "@/lib/marketing/performance-pubs";
import { touchesAttribuees, type ModeAttribution, type ToucheLue } from "@/lib/marketing/touches";

/** Sources qui coûtent de l'argent (la dépense s'y impute) ; le total ne divise que par leurs leads. */
export const SOURCES_PAYANTES: readonly Source[] = [
  "Facebook / Instagram (pub)",
  "Google Ads",
  "Publicité (plateforme inconnue)",
  "SoumissionRénovation (achetés)",
  "Porte-à-porte",
];

export interface Periode {
  debut: Date;
  fin: Date;
}

/** Les `jours` derniers jours civils de Québec, aujourd'hui compris : de minuit (heure de Québec) à maintenant. */
export function periodeQuebec(jours: number, maintenant = new Date()): Periode {
  return { debut: debutPeriode(jours, maintenant), fin: maintenant };
}

/** Les `jours` jours civils de Québec qui précèdent `p` (comparaison avec la période d'avant). */
export function periodePrecedente(p: Periode, jours: number): Periode {
  return { debut: debutPeriode(jours, new Date(p.debut.getTime() - 1)), fin: p.debut };
}

const PREFIXE_RBQ = "Prospect B2B importé du registre RBQ";

/**
 * Les « prospects » créés par la prospection (permis de la Ville, registre RBQ) ne sont PAS des demandes entrantes :
 * exclus du coût par lead et de l'entonnoir.
 */
export const PAS_PROSPECTION: Prisma.LeadWhereInput = {
  permisSignaux: { none: {} },
  OR: [{ description: null }, { NOT: { description: { startsWith: PREFIXE_RBQ } } }],
};

export interface LeadAttribue {
  id: string;
  clientId: string | null;
  createdAt: Date;
  stage: string;
  rdvAt: Date | null;
  source: Source;
  /** Lead créé par une visite reliée du site (conversion visite → demande). */
  viaSite: boolean;
  /** Prix payé pour un lead acheté (qualificationData.cout_lead), sinon null. */
  coutLead: number | null;
  /** Événements déjà envoyés à Meta (MetaCapiLog) : étapes déjà passées. */
  evenements: string[];
}

/**
 * Leads attribués à la période, chacun avec SA source (prospection exclue). Attribution par contact (L2A-37) : un lead
 * compte dans la période de sa dernière touche (LeadTouche) et pour la source de cette touche — une personne venue du site
 * il y a 45 jours puis d'une pub Meta hier compte pour la pub. Lead sans aucune touche (créé par un chemin qui n'en écrit
 * pas, ex. saisie à la main) : Lead.createdAt et la source du lead, comme avant (visite du site reliée → canal de la 1re
 * page vue ; Lead Ads Meta ; source saisie).
 */
export async function leadsAttribues(db: PrismaClient, debut: Date, fin: Date, mode: ModeAttribution = "dernier"): Promise<LeadAttribue[]> {
  const touches = await touchesAttribuees(db, debut, fin, mode).catch(() => new Map<string, ToucheLue>());
  const leads = await db.lead.findMany({
    where: {
      AND: [
        PAS_PROSPECTION,
        { OR: [{ createdAt: { gte: debut, lt: fin }, touches: { none: {} } }, ...(touches.size ? [{ id: { in: [...touches.keys()] } }] : [])] },
      ],
    },
    select: {
      id: true, clientId: true, createdAt: true, stage: true, rdvAt: true, source: true, metaLeadId: true, qualificationData: true,
      metaCapiLogs: { select: { eventName: true } },
    },
  });
  const ids = leads.map((l) => l.id);

  // Canal de la visite qui a créé le lead = source de la 1re page vue de cette visite.
  const vuesLead = ids.length ? await db.siteVue.findMany({ where: { leadId: { in: ids } }, select: { leadId: true, session: true } }) : [];
  const sessions = [...new Set(vuesLead.map((v) => v.session))];
  const premieres = sessions.length
    ? await db.siteVue.findMany({ where: { session: { in: sessions } }, select: { session: true, source: true, creeLe: true }, orderBy: { creeLe: "asc" } })
    : [];
  const canalSession = new Map<string, string>();
  for (const v of premieres) if (!canalSession.has(v.session)) canalSession.set(v.session, v.source);
  const canalLead = new Map<string, string>();
  for (const v of vuesLead) if (v.leadId && canalSession.has(v.session)) canalLead.set(v.leadId, canalSession.get(v.session)!);

  return leads.map((l) => {
    const q = (l.qualificationData ?? {}) as Record<string, unknown>;
    const t = touches.get(l.id);
    const canalSite = canalLead.get(l.id) ?? null;
    const metaLeadgen = !!l.metaLeadId || typeof q.meta_leadgen_id === "string";
    const source = t ? sourceDeTouche(t, canalSite) : sourceDuLead({ source: l.source, canalSite, metaLeadgen });
    return {
      id: l.id,
      clientId: l.clientId,
      createdAt: l.createdAt,
      stage: String(l.stage),
      rdvAt: l.rdvAt,
      source,
      viaSite: !!canalSite && source !== "SoumissionRénovation (achetés)" && source !== "Porte-à-porte",
      coutLead: typeof q.cout_lead === "number" && q.cout_lead > 0 ? q.cout_lead : null,
      evenements: l.metaCapiLogs.map((e) => e.eventName),
    };
  });
}

/**
 * Source d'une touche (code pur) : achat et porte-à-porte d'abord ; une touche du site prend le canal de la visite reliée ;
 * pub Meta connue ou Lead Ads → Facebook / Instagram ; gclid → Google Ads ; sinon la source de la touche.
 */
export function sourceDeTouche(t: Pick<ToucheLue, "source" | "canal" | "metaAdId" | "gclid">, canalSite: string | null): Source {
  if (t.source === "SOUMISSION_RENOVATION" || t.source === "PORTE_A_PORTE") return sourceDuLead({ source: t.source });
  if (t.metaAdId || /meta_lead_ads/.test(t.canal ?? "")) return "Facebook / Instagram (pub)";
  if (t.gclid) return "Google Ads";
  return sourceDuLead({ source: t.source, canalSite: t.source === "WEB" || t.source === "VISUALISEUR_IA" ? canalSite : null });
}

export interface DepenseSource {
  source: Source;
  montant: number;
  clics: number;
  impressions: number;
}

/**
 * Dépenses de la période par source : pubs (AdInsight, jours civils de Québec de la période), leads achetés (prix des
 * leads arrivés), commissions du porte-à-porte (calculées dans la période, hors annulées).
 */
export async function depensesParSource(db: PrismaClient, debut: Date, fin: Date, leads: LeadAttribue[]): Promise<DepenseSource[]> {
  const [pubs, commissions] = await Promise.all([
    db.adInsight.findMany({
      where: { date: { gte: jourCivil(debut), lte: jourCivil(new Date(fin.getTime() - 1)) } },
      select: { platform: true, spend: true, clicks: true, impressions: true },
    }),
    db.commissionPap.findMany({ where: { calculeeLe: { gte: debut, lt: fin }, statut: { not: "ANNULEE" } }, select: { montant: true } }),
  ]);
  const res: DepenseSource[] = pubs.map((p) => ({ source: sourceDePlateforme(p.platform), montant: Number(p.spend), clics: p.clicks, impressions: p.impressions }));
  const achetes = leads.filter((l) => l.source === "SoumissionRénovation (achetés)").reduce((t, l) => t + (l.coutLead ?? 0), 0);
  if (achetes > 0) res.push({ source: "SoumissionRénovation (achetés)", montant: achetes, clics: 0, impressions: 0 });
  const pap = commissions.reduce((t, c) => t + Number(c.montant), 0);
  if (pap > 0) res.push({ source: "Porte-à-porte", montant: pap, clics: 0, impressions: 0 });
  return res;
}

export interface CoutParEtape {
  /** Source demandée (null = toutes les sources payantes). */
  source: Source | null;
  depense: number;
  /** Détail de la dépense : pub (Meta + Google), leads achetés, commissions du porte-à-porte. */
  detail: { pub: number; achetes: number; commissions: number };
  leads: number;
  rdv: number;
  contrats: number;
  coutParLead: number | null;
  coutParRdv: number | null;
  coutParContrat: number | null;
}

const arrondi2 = (n: number) => Math.round(n * 100) / 100;

/** Calcul (fonction pure, testée) : une source, ou toutes les sources payantes. */
export function calculerCoutParEtape(
  depenses: Pick<DepenseSource, "source" | "montant">[],
  leads: Pick<LeadAttribue, "source" | "stage" | "rdvAt" | "evenements">[],
  source?: Source | null,
): CoutParEtape {
  const garde = (s: Source) => (source ? s === source : SOURCES_PAYANTES.includes(s));
  const detail = { pub: 0, achetes: 0, commissions: 0 };
  for (const d of depenses) {
    if (!garde(d.source)) continue;
    if (d.source === "SoumissionRénovation (achetés)") detail.achetes += d.montant;
    else if (d.source === "Porte-à-porte") detail.commissions += d.montant;
    else detail.pub += d.montant;
  }
  let n = 0, rdv = 0, contrats = 0;
  for (const l of leads) {
    if (!garde(l.source)) continue;
    n++;
    const a = atteintes(l.stage, l.rdvAt, l.evenements);
    if (a.rdv) rdv++;
    if (a.gagne) contrats++;
  }
  const depense = arrondi2(detail.pub + detail.achetes + detail.commissions);
  return {
    source: source ?? null,
    depense,
    detail: { pub: arrondi2(detail.pub), achetes: arrondi2(detail.achetes), commissions: arrondi2(detail.commissions) },
    leads: n,
    rdv,
    contrats,
    coutParLead: cout(depense, n),
    coutParRdv: cout(depense, rdv),
    coutParContrat: cout(depense, contrats),
  };
}

/**
 * Coût par lead / RDV / contrat de la période (organisation en cours) : MÊME calcul que la page Rendement (onglet Sources,
 * mode cohorte, `cohorte` de lib/rendement/lecture.ts) : leads VALIDES créés dans la période (bidon, prospection et leads
 * retirés de la liste exclus ; perdus / finis archivés automatiquement gardés, `archiveCompte`), source unique
 * (`sourceRendement`), RDV obtenus (`rdvObtenu`), contrats = soumission signée, dépenses + saisies à la main (L7-08).
 * Une source : mêmes chiffres que sa ligne de Rendement ; sans source : sources payantes seulement.
 */
export async function coutParEtape(o: { debut: Date; fin: Date; source?: Source | null }): Promise<CoutParEtape> {
  const { db } = await prismaOrg();
  // Import différé : lib/rendement importe ce module (calcul unique de la dépense) ; pas de cycle au chargement.
  const [{ cohorte }, { coutParEtapeCohorte }, { periodeDesInstants }] = await Promise.all([
    import("@/lib/rendement/lecture"),
    import("@/lib/rendement/indicateurs"),
    import("@/lib/rendement/periode"),
  ]);
  const c = await cohorte(db, periodeDesInstants(o.debut, o.fin));
  return coutParEtapeCohorte(c.leads, c.depenses, o.source ?? null);
}
