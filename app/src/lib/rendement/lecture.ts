/**
 * L7-01 / L7-02 / L7-08 — Lectures de la page Rendement, onglet Sources (mode COHORTE) et de `rendement.lire` (MCP).
 *
 * Ici : requêtes SEULEMENT (client `prismaPourOrg` de l'organisation demandée). Toutes les définitions sont celles des
 * modules purs : période (periode.ts), lead valide et source unique (sources.ts), chiffres par source (indicateurs.ts
 * `cohorteParSource`), dépenses pub / leads achetés / commissions du porte-à-porte (`depensesParSource`, calcul unique du
 * coût par lead, lib/marketing/cout-par-lead.ts), touches (lib/marketing/touches.ts). S'y ajoutent les dépenses saisies à
 * la main (DepenseMarketing, L7-08).
 *
 * Données de rattachement (lecture seulement, pas de nouvelle définition) :
 *  - canal du site d'un lead = source de la 1re page vue de la visite reliée (même lecture que `leadsAttribues`) ;
 *  - soumissions d'un lead = celles qui portent son leadId ; une soumission sans lead d'un client de la cohorte va au
 *    lead le plus récent de ce client créé avant elle ;
 *  - soumission « envoyée » : `premierEnvoiLe` (L4-01) ; les soumissions envoyées AVANT L4-01 n'ont pas cette date
 *    (colonne sans reprise) : leur statut sorti du brouillon (ENVOYE, ACCEPTE, REFUSE, EXPIRE) en tient lieu ;
 *  - archivage : les leads PERDU / FINI sont archivés AUTOMATIQUEMENT après 2 jours d'inactivité (api/worker/jobs) ;
 *    cet archivage-là ne les exclut pas (sinon la cohorte perdrait ses contrats signés et ses pertes), même règle que
 *    l'entonnoir (`archiveCompte`, lib/leads/historique-etapes.ts) ;
 *  - coût prévu d'un projet = Project.budget quand le projet a un budget interne (au moins un BudgetItem : Project.budget
 *    est alors le total des postes, lib/projects/budget.ts), sinon projet non budgété.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { PAS_PROSPECTION, depensesParSource, type LeadAttribue } from "@/lib/marketing/cout-par-lead";
import { touchesAttribuees, type ToucheLue } from "@/lib/marketing/touches";
import type { Source } from "@/lib/marketing/entonnoir";
import { journal } from "@/lib/journal";
import { archiveCompte } from "@/lib/leads/historique-etapes";
import { periodePrecedente, type PeriodeRendement } from "./periode";
import { estClientRepete, raisonInvalide, sourceRendement, type SourceRendement } from "./sources";
import {
  cohorteParSource,
  type DepenseRendement,
  type LeadRendement,
  type LigneSource,
  type QuoteRendement,
} from "./indicateurs";

/** « À regarder » : au plus N constats. */
export const MAX_CONSTATS = 3;
/** Seuil de leads d'une source pour le constat « beaucoup de leads, aucun RDV ». */
export const LEADS_MIN_SANS_RDV = 10;
/** Seuil de leads d'une source payante pour le constat « dépense sans contrat ». */
export const LEADS_MIN_SANS_CONTRAT = 5;

const STATUTS_SORTIS_DU_BROUILLON = new Set(["ENVOYE", "ACCEPTE", "REFUSE", "EXPIRE"]);

export interface Constat {
  ton: "alerte" | "bon" | "info";
  texte: string;
}

export interface DepenseManuelle {
  id: string;
  source: string;
  montant: number;
  /** AAAA-MM-JJ (jour de Québec). */
  date: string;
  note: string | null;
  creeParId: string | null;
}

export interface LectureSources {
  periode: PeriodeRendement;
  precedente: PeriodeRendement;
  lignes: LigneSource[];
  total: LigneSource;
  /** Total de la période précédente de même longueur (écarts des tuiles). */
  totalPrecedent: LigneSource;
  /** Encart « À regarder » (au plus 3). */
  constats: Constat[];
  /** Dernière synchronisation des pubs (AdInsight.syncedAt), null = jamais. */
  derniereSyncPub: Date | null;
  /** Leads créés dans la période mais exclus (archivés, bidon, prospection). */
  leadsExclus: number;
  /** Dépenses saisies à la main dans la période (L7-08), les plus récentes d'abord. */
  depensesManuelles: DepenseManuelle[];
}

const SELECT_LEAD = {
  id: true, clientId: true, createdAt: true, stage: true, rdvAt: true, source: true, metaLeadId: true, qualificationData: true,
  title: true, description: true, details: true, phone: true, archivedAt: true,
  metaCapiLogs: { select: { eventName: true } },
  etapesHistorique: { where: { a: "RDV_BOOKE" }, select: { id: true }, take: 1 },
  appointments: { where: { statut: { not: "ANNULE" } }, select: { id: true }, take: 1 },
} satisfies Prisma.LeadSelect;

const jourDate = (jour: string) => new Date(`${jour}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Canal du site de chaque lead : source de la 1re page vue de la visite reliée (même lecture que leadsAttribues). */
async function canauxDuSite(db: PrismaClient, ids: string[]): Promise<Map<string, string>> {
  const canalLead = new Map<string, string>();
  if (!ids.length) return canalLead;
  const vuesLead = await db.siteVue.findMany({ where: { leadId: { in: ids } }, select: { leadId: true, session: true } });
  const sessions = [...new Set(vuesLead.map((v) => v.session))];
  if (!sessions.length) return canalLead;
  const premieres = await db.siteVue.findMany({ where: { session: { in: sessions } }, select: { session: true, source: true, creeLe: true }, orderBy: { creeLe: "asc" } });
  const canalSession = new Map<string, string>();
  for (const v of premieres) if (!canalSession.has(v.session)) canalSession.set(v.session, v.source);
  for (const v of vuesLead) if (v.leadId && canalSession.has(v.session)) canalLead.set(v.leadId, canalSession.get(v.session)!);
  return canalLead;
}

/** Dépenses saisies à la main de la période (jours de Québec, corbeille exclue). */
export async function depensesManuelles(db: PrismaClient, p: Pick<PeriodeRendement, "jourDebut" | "jourFin">): Promise<DepenseManuelle[]> {
  const lignes = await db.depenseMarketing.findMany({
    where: { supprimeLe: null, date: { gte: jourDate(p.jourDebut), lte: jourDate(p.jourFin) } },
    orderBy: [{ date: "desc" }, { creeLe: "desc" }],
    select: { id: true, source: true, montant: true, date: true, note: true, creeParId: true },
  });
  return lignes.map((d) => ({ id: d.id, source: d.source, montant: Number(d.montant), date: ymd(d.date), note: d.note, creeParId: d.creeParId }));
}

interface Cohorte {
  leads: LeadRendement[];
  depenses: DepenseRendement[];
  exclus: number;
  manuelles: DepenseManuelle[];
}

/** Leads VALIDES créés dans la période (avec source, étapes, soumissions) et dépenses de la période. */
export async function cohorte(db: PrismaClient, p: PeriodeRendement): Promise<Cohorte> {
  const creeDans = { createdAt: { gte: p.debut, lt: p.fin } };
  const [bruts, prospection, touches] = await Promise.all([
    db.lead.findMany({ where: creeDans, select: SELECT_LEAD }),
    db.lead.findMany({ where: { ...creeDans, NOT: PAS_PROSPECTION }, select: { id: true } }),
    touchesAttribuees(db, p.debut, p.fin).catch((e) => {
      journal.warn("[rendement] touches illisibles, source du lead seulement :", (e as Error).message);
      return new Map<string, ToucheLue>();
    }),
  ]);
  const estProspection = new Set(prospection.map((l) => l.id));
  const valides = bruts.filter((l) =>
    raisonInvalide({ archivedAt: archiveCompte(l.stage, l.archivedAt), prospection: estProspection.has(l.id), titre: l.title, description: l.description, details: l.details, telephone: l.phone }) === null,
  );
  const ids = valides.map((l) => l.id);
  const clients = [...new Set(valides.map((l) => l.clientId).filter((c): c is string => !!c))];

  const [canaux, premieresSignatures, quotes] = await Promise.all([
    canauxDuSite(db, ids),
    clients.length
      ? db.quote.findMany({ where: { clientId: { in: clients }, signedAt: { not: null } }, select: { clientId: true, signedAt: true } })
      : Promise.resolve([] as { clientId: string | null; signedAt: Date | null }[]),
    ids.length
      ? db.quote.findMany({
          where: { OR: [{ leadId: { in: ids } }, ...(clients.length ? [{ leadId: null, clientId: { in: clients } }] : [])] },
          select: {
            leadId: true, clientId: true, createdAt: true, status: true, sousTotal: true, premierEnvoiLe: true, brouillonAnnuleLe: true, signedAt: true,
            project: { select: { budget: true, _count: { select: { budgetItems: true } } } },
          },
        })
      : Promise.resolve([]),
  ]);
  // Première signature de chaque client (« Client répété »).
  const premiereSignature = new Map<string, Date>();
  for (const q of premieresSignatures) {
    if (!q.clientId || !q.signedAt) continue;
    const d = premiereSignature.get(q.clientId);
    if (!d || q.signedAt < d) premiereSignature.set(q.clientId, q.signedAt);
  }

  // Soumissions → leads.
  const parLead = new Map<string, QuoteRendement[]>();
  const leadsDuClient = new Map<string, { id: string; createdAt: Date }[]>();
  for (const l of valides) if (l.clientId) leadsDuClient.set(l.clientId, [...(leadsDuClient.get(l.clientId) ?? []), { id: l.id, createdAt: l.createdAt }]);
  for (const q of quotes) {
    let leadId = q.leadId;
    if (!leadId && q.clientId) {
      const avant = (leadsDuClient.get(q.clientId) ?? []).filter((l) => l.createdAt <= q.createdAt).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      leadId = avant[0]?.id ?? null;
    }
    if (!leadId) continue;
    const budgete = !!q.project && q.project._count.budgetItems > 0 && q.project.budget != null;
    parLead.set(leadId, [
      ...(parLead.get(leadId) ?? []),
      {
        sousTotal: Number(q.sousTotal),
        premierEnvoiLe: q.premierEnvoiLe ?? (STATUTS_SORTIS_DU_BROUILLON.has(String(q.status)) ? q.createdAt : null),
        brouillonAnnuleLe: q.brouillonAnnuleLe,
        signedAt: q.signedAt,
        coutPrevu: budgete ? Number(q.project!.budget) : null,
      },
    ]);
  }

  const leads: (LeadRendement & { coutLead: number | null; id: string; clientId: string | null; createdAt: Date; canalSite: string | null })[] = valides.map((l) => {
    const q = (l.qualificationData ?? {}) as Record<string, unknown>;
    const canalSite = canaux.get(l.id) ?? null;
    const source: SourceRendement = sourceRendement({
      source: l.source ? String(l.source) : null,
      metaLeadgen: !!l.metaLeadId || typeof q.meta_leadgen_id === "string",
      canalSite,
      touche: touches.get(l.id) ?? null,
      clientRepete: estClientRepete(l.createdAt, l.clientId ? premiereSignature.get(l.clientId) : null),
    });
    return {
      id: l.id,
      clientId: l.clientId,
      createdAt: l.createdAt,
      canalSite,
      source,
      stage: l.stage,
      rdvAt: l.rdvAt,
      evenements: l.metaCapiLogs.map((e) => e.eventName),
      aEuRdvBooke: l.etapesHistorique.length > 0,
      rdvNonAnnule: l.appointments.length > 0,
      quotes: parLead.get(l.id) ?? [],
      coutLead: typeof q.cout_lead === "number" && q.cout_lead > 0 ? q.cout_lead : null,
    };
  });

  // Dépenses : calcul unique (pubs, leads achetés de la cohorte, commissions du porte-à-porte) + saisies à la main.
  const pourDepenses: LeadAttribue[] = leads.map((l) => ({
    id: l.id, clientId: l.clientId, createdAt: l.createdAt, stage: String(l.stage), rdvAt: l.rdvAt, source: l.source as Source,
    viaSite: !!l.canalSite, coutLead: l.coutLead, evenements: l.evenements,
  }));
  const [auto, manuelles] = await Promise.all([depensesParSource(db, p.debut, p.fin, pourDepenses), depensesManuelles(db, p)]);
  const depenses: DepenseRendement[] = [
    ...auto.map((d) => ({ source: d.source as SourceRendement, montant: d.montant })),
    ...manuelles.map((d) => ({ source: d.source as SourceRendement, montant: d.montant })),
  ];
  return { leads, depenses, exclus: bruts.length - valides.length, manuelles };
}

const fmtArgent = (n: number) => `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 }).format(n)} $`;

/** Encart « À regarder » (code pur) : au plus 3 constats, alertes d'abord. */
export function constatsSources(lignes: LigneSource[], jours: number): Constat[] {
  const alertes: Constat[] = [];
  const bons: Constat[] = [];
  const periode = jours >= 365 ? "12 mois" : `${jours} j`;
  for (const l of lignes) {
    if ((l.depense ?? 0) > 0 && l.leads === 0) alertes.push({ ton: "alerte", texte: `${l.source} : ${fmtArgent(l.depense!)} dépensés, aucun lead en ${periode}.` });
    else if (l.leads >= LEADS_MIN_SANS_RDV && l.rdv === 0) alertes.push({ ton: "alerte", texte: `${l.source} : ${l.leads} leads, 0 RDV en ${periode}.` });
    else if ((l.depense ?? 0) > 0 && l.leads >= LEADS_MIN_SANS_CONTRAT && l.contrats === 0) alertes.push({ ton: "alerte", texte: `${l.source} : ${fmtArgent(l.depense!)} dépensés, ${l.leads} leads, aucun contrat signé.` });
  }
  const meilleure = lignes.filter((l) => l.rendement != null && l.rendement >= 1 && l.contrats > 0).sort((a, b) => (b.rendement ?? 0) - (a.rendement ?? 0))[0];
  if (meilleure) bons.push({ ton: "bon", texte: `Meilleur rendement : ${meilleure.source}, 1 $ dépensé = ${String(meilleure.rendement).replace(".", ",")} $ signés.` });
  return [...alertes, ...bons].slice(0, MAX_CONSTATS);
}

/**
 * Onglet Sources (COHORTE) : une ligne par source, total, total de la période précédente, constats « À regarder »,
 * dernière synchro des pubs, dépenses saisies à la main de la période.
 */
export async function lireSources(organizationId: string, periode: PeriodeRendement): Promise<LectureSources> {
  const db = prismaPourOrg(prisma, organizationId);
  const precedente = periodePrecedente(periode);
  const [c, cp, sync] = await Promise.all([
    cohorte(db, periode),
    cohorte(db, precedente),
    db.adInsight.findFirst({ orderBy: { syncedAt: "desc" }, select: { syncedAt: true } }),
  ]);
  const { lignes, total } = cohorteParSource(c.leads, c.depenses);
  const { total: totalPrecedent } = cohorteParSource(cp.leads, cp.depenses);
  return {
    periode,
    precedente,
    lignes,
    total,
    totalPrecedent,
    constats: constatsSources(lignes, periode.jours),
    derniereSyncPub: sync?.syncedAt ?? null,
    leadsExclus: c.exclus,
    depensesManuelles: c.manuelles,
  };
}
