// Données du tableau de bord unique « Marketing & analyse » (/marketing-analyse).
// Logique de calcul : lib/marketing/entonnoir.ts (pure, testée). Ici : lectures seulement.
import type { AdPlatform } from "@prisma/client";
import { sqlOrg } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { rapportSite } from "@/server/site-stats";
import {
  construireEntonnoir,
  rattacherSoumissions,
  sourceDuCanal,
  type DemandeCohorte,
  type DepensePub,
  type Periode,
  type Source,
} from "@/lib/marketing/entonnoir";
import {
  PAS_PROSPECTION,
  calculerCoutParEtape,
  depensesParSource,
  leadsAttribues,
  periodePrecedente,
  periodeQuebec,
  type LeadAttribue,
} from "@/lib/marketing/cout-par-lead";
import { jourCivil } from "@/lib/marketing/performance-pubs";

async function revenuComptable(debut: Date, fin: Date): Promise<number> {
  const organizationId = await getOrgId();
  // Même source de vérité que le tableau de bord (src/server/dashboard.ts) : comptes PRODUITS
  // des écritures COMPTABILISE (les contrepassations s'annulent d'elles-mêmes).
  const r = await sqlOrg(organizationId).$queryRaw<{ revenu: number }[]>`
    SELECT COALESCE(SUM(l.credit - l.debit), 0)::float AS revenu
    FROM "JournalLine" l
    JOIN "Account" a ON a.id = l."accountId"
    JOIN "JournalEntry" e ON e.id = l."journalEntryId"
    WHERE e.statut = 'COMPTABILISE' AND a.type = 'PRODUITS'
      AND e."date" >= ${debut} AND e."date" < ${fin}
      AND l."organizationId" = ${organizationId} AND a."organizationId" = ${organizationId} AND e."organizationId" = ${organizationId}
  `;
  return Math.round((r[0]?.revenu ?? 0) * 100) / 100;
}

async function depensesPub(debut: Date, fin: Date, leads: LeadAttribue[]) {
  const { db } = await prismaOrg();
  // Dépenses par source : même calcul que le coût par lead (lib/marketing/cout-par-lead.ts) : pubs, leads achetés,
  // commissions du porte-à-porte (L2A-35, L2A-36).
  const [depenses, lignes] = await Promise.all([
    depensesParSource(db, debut, fin, leads),
    db.adInsight.findMany({
      where: { date: { gte: jourCivil(debut), lte: jourCivil(new Date(fin.getTime() - 1)) } },
      select: { platform: true, campaignId: true, campaignName: true, spend: true, clicks: true, leads: true },
    }),
  ]);
  const campagnes = new Map<string, { plateforme: AdPlatform; id: string; nom: string; depense: number; clics: number; leadsPlateforme: number }>();
  for (const l of lignes) {
    const k = `${l.platform}|${l.campaignId}`;
    const c = campagnes.get(k) ?? { plateforme: l.platform, id: l.campaignId, nom: l.campaignName, depense: 0, clics: 0, leadsPlateforme: 0 };
    c.depense += Number(l.spend);
    c.clics += l.clicks;
    c.leadsPlateforme += l.leads;
    campagnes.set(k, c);
  }
  const pub: DepensePub[] = depenses;
  return { depenses: pub, campagnes: [...campagnes.values()].sort((a, b) => b.depense - a.depense), nbLignes: lignes.length };
}

async function cohorte(debut: Date, fin: Date) {
  const { db } = await prismaOrg();
  const [leads, exclus] = await Promise.all([
    leadsAttribues(db, debut, fin),
    db.lead.count({ where: { createdAt: { gte: debut, lt: fin }, NOT: PAS_PROSPECTION } }),
  ]);
  const ids = leads.map((l) => l.id);
  const clients = [...new Set(leads.map((l) => l.clientId).filter((c): c is string => !!c))];

  const soumissions = ids.length
    ? await db.quote.findMany({
        // Brouillons annulés (jamais envoyés) : hors entonnoir.
        where: { brouillonAnnuleLe: null, OR: [{ leadId: { in: ids } }, ...(clients.length ? [{ leadId: null, clientId: { in: clients } }] : [])] },
        select: { id: true, leadId: true, clientId: true, createdAt: true, status: true, sousTotal: true },
      })
    : [];

  const rattache = rattacherSoumissions(
    leads.map((l) => ({ id: l.id, clientId: l.clientId, creeLe: l.createdAt, etape: l.stage })),
    soumissions.map((q) => ({ id: q.id, leadId: q.leadId, clientId: q.clientId, creeLe: q.createdAt, statut: q.status, sousTotal: Number(q.sousTotal) })),
  );

  const demandesDuSite: Partial<Record<Source, number>> = {};
  const demandes: DemandeCohorte[] = leads.map((l) => {
    if (l.viaSite) demandesDuSite[l.source] = (demandesDuSite[l.source] ?? 0) + 1;
    const r = rattache.get(l.id)!;
    return { source: l.source, ...r };
  });
  return { leads, demandes, demandesDuSite, exclus };
}

export async function tableauMarketing(jours: Periode) {
  // Jours civils de Québec (L2A-36) : mêmes bornes que /marketing et /pubs.
  const { debut, fin } = periodeQuebec(jours);
  const { debut: debutPrec } = periodePrecedente({ debut, fin }, jours);

  const [coh, cohPrec] = await Promise.all([cohorte(debut, fin), cohorte(debutPrec, debut)]);
  const [site, pub, pubPrec, revenu, revenuPrec, contenu, derniereSync] = await Promise.all([
    rapportSite(jours),
    depensesPub(debut, fin, coh.leads),
    depensesPub(debutPrec, debut, cohPrec.leads),
    revenuComptable(debut, fin),
    revenuComptable(debutPrec, debut),
    (await prismaOrg()).db.contentPost.groupBy({ by: ["statut"], _count: { _all: true } }),
    (await prismaOrg()).db.adInsight.findFirst({ orderBy: { syncedAt: "desc" }, select: { syncedAt: true } }),
  ]);

  const visites: Partial<Record<Source, number>> = {};
  for (const s of site.sources) {
    const src = sourceDuCanal(s.nom);
    visites[src] = (visites[src] ?? 0) + s.visites;
  }
  const entonnoir = construireEntonnoir({ depenses: pub.depenses, visites, demandes: coh.demandes, demandesDuSite: coh.demandesDuSite });
  // Période précédente : pas de visites par source (le rapport du site ne les détaille que pour la période),
  // on n'en compare que le total.
  const prec = construireEntonnoir({ depenses: pubPrec.depenses, visites: {}, demandes: cohPrec.demandes, demandesDuSite: {} });
  // Coût par lead UNIQUE (lib/marketing/cout-par-lead.ts) : dépense ÷ leads des sources payantes. Le total de
  // l'entonnoir (« Coût par demande ») le reprend, pour que /marketing, /marketing-analyse et /pubs disent le même chiffre.
  const coutParLead = calculerCoutParEtape(pub.depenses, coh.leads);
  const coutParLeadPrec = calculerCoutParEtape(pubPrec.depenses, cohPrec.leads);
  entonnoir.total.coutParDemande = coutParLead.coutParLead;
  entonnoir.total.coutParContrat = coutParLead.coutParContrat;
  prec.total.coutParDemande = coutParLeadPrec.coutParLead;
  prec.total.coutParContrat = coutParLeadPrec.coutParContrat;

  return {
    jours,
    debut,
    fin,
    entonnoir,
    coutParLead,
    precedent: { ...prec.total, visites: site.precedent.visites },
    revenu,
    revenuPrec,
    exclusProspection: coh.exclus,
    pub: { campagnes: pub.campagnes, aDesDonnees: pub.nbLignes > 0, derniereSync: derniereSync?.syncedAt ?? null },
    site: {
      totaux: site.totaux,
      pages: site.pages.slice(0, 5),
      premiereVue: site.premiereVue,
    },
    contenu: Object.fromEntries(contenu.map((c) => [c.statut, c._count._all])) as Record<string, number>,
  };
}
