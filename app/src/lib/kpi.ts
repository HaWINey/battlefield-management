/**
 * KPIs de la compagnie — calculés en lecture seule pour la page Analytique
 * et pour le portrait envoyé à l'analyste IA.
 * Fenêtres : semaine courante (lundi), mois courant, 30/90 derniers jours.
 */

import { aujourdhuiQuebec, debutJourQuebec, instantQuebec, lundiDe, partiesQuebec } from "@/lib/fuseau-quebec";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { TAUX_HORAIRE } from "@/lib/soumission-pricing";

/** Factures qui ne comptent ni dans le facturé ni dans les comptes clients (L2B-19). */
const STATUTS_FACTURE_EXCLUS = ["BROUILLON", "ANNULEE"] as const;

/**
 * Coût de main-d'œuvre de pointages : heures × coût horaire de l'employé, 65 $/h s'il est inconnu
 * (même règle que le coût réel des projets, L2B-11).
 */
export function coutMainOeuvre(
  entrees: { heuresTravaillees: unknown; resource: { coutHoraire: unknown } | null }[],
): number {
  return entrees.reduce((s, e) => {
    const taux = Number(e.resource?.coutHoraire ?? 0);
    return s + Number(e.heuresTravaillees ?? 0) * (taux > 0 ? taux : TAUX_HORAIRE);
  }, 0);
}

function startOfWeek(d = new Date()): Date {
  return debutJourQuebec(lundiDe(aujourdhuiQuebec(d))); // lundi 0 h, heure de Québec (le conteneur est en UTC)
}

function startOfMonth(d = new Date()): Date {
  return debutJourQuebec(`${aujourdhuiQuebec(d).slice(0, 7)}-01`); // le 1er à 0 h, heure de Québec
}

function daysAgo(n: number): Date {
  return new Date(Date.now() - n * 86400000);
}

const HOUR = 3600000;

/** Heures ouvrables pour le délai de premier contact (L2A-42) : de 8 h à 20 h, heure de Québec, tous les jours. */
const DEBUT_OUVRABLE = 8;
const FIN_OUVRABLE = 20;

/** Millisecondes de [debut, fin] comprises entre 8 h et 20 h, heure de Québec (la nuit ne compte pas). */
export function msOuvrables(debut: Date, fin: Date): number {
  if (fin.getTime() <= debut.getTime()) return 0;
  let total = 0;
  const q = partiesQuebec(debut);
  // Jours civils de Québec, du jour de `debut` à celui de `fin` (Date.UTC normalise le débordement du mois).
  for (let i = 0; ; i++) {
    const j = new Date(Date.UTC(q.annee, q.mois - 1, q.jour + i));
    const ouverture = instantQuebec(j.getUTCFullYear(), j.getUTCMonth() + 1, j.getUTCDate(), DEBUT_OUVRABLE);
    if (ouverture.getTime() >= fin.getTime()) break;
    const fermeture = instantQuebec(j.getUTCFullYear(), j.getUTCMonth() + 1, j.getUTCDate(), FIN_OUVRABLE);
    const a = Math.max(ouverture.getTime(), debut.getTime());
    const b = Math.min(fermeture.getTime(), fin.getTime());
    if (b > a) total += b - a;
  }
  return total;
}

/** Médiane (null si vide). */
export function mediane(arr: number[]): number | null {
  if (!arr.length) return null;
  const t = [...arr].sort((a, b) => a - b);
  const m = Math.floor(t.length / 2);
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
}

export interface CompanyKpis {
  generatedAt: string;
  leads: {
    total: number;
    nouveauxMois: number;
    nouveauxMoisDernier: number;
    parStatut: Record<string, number>;
    tempsPremiereReponseMin: number | null; // « Premier contact » : création → 1er texto OU courriel sortant, MÉDIANE, minutes de 8 h à 20 h (Québec), 30 j
    premierContactParCanalMin: { SMS: number | null; EMAIL: number | null }; // même mesure, par canal du 1er contact
    tempsReponseConversationMin: number | null; // entrant → sortant suivant (30 j)
    tauxConversionPct: number | null; // leads gagnés ou convertis / leads (90 j)
    rdvAVenir: number;
    optOuts: number;
    conversationsActives: number;
    messagesIa7j: number;
  };
  projets: {
    parStatut: Record<string, number>;
    enRetard: number; // EN_COURS avec date de fin dépassée
    completionMoyennePct: number | null; // avancement moyen des tâches Gantt (projets en cours)
    tachesOuvertes: number;
    tachesEnRetard: number;
  };
  equipe: {
    heuresSemaine: number;
    heuresSuppSemaine: number;
    coutSemaine: number;
    heuresMois: number;
    punchsActifs: number;
    tauxApprobationPct: number | null; // pointages terminés 30 j
    employesActifs: number;
  };
  ventes: {
    devisEnvoyesMois: number;
    devisAcceptesMois: number;
    valeurAccepteeMois: number;
    tauxAcceptationPct: number | null; // 90 j, décidés seulement
    valeurPipeline: number; // brouillons + envoyés
    delaiAcceptationJours: number | null; // approx (création → décision, 90 j)
  };
  finance: {
    factureMois: number; // hors taxes, factures annulées exclues
    encaisseMois: number;
    comptesClients: number; // AR : facturé non payé
    depensesMois: number; // dépenses directes + factures fournisseurs (HT)
    coutMoMois: number;
    margeBruteMoisPct: number | null;
  };
}

export async function getCompanyKpis(): Promise<CompanyKpis> {
  const now = new Date();
  const sem = startOfWeek(now);
  const mois = startOfMonth(now);
  const moisDernier = startOfMonth(new Date(mois.getTime() - 86_400_000));
  const j30 = daysAgo(30);
  const j90 = daysAgo(90);

  const [
    leadsTotal,
    leadsParStatut,
    leadsMois,
    leadsMoisDernier,
    leadsRecentsAvecMessages,
    rdvAVenir,
    optOuts,
    messagesIa7j,
    projetsParStatut,
    projetsEnRetard,
    tachesGantt,
    todosOuverts,
    todosEnRetard,
    punchsSemaine,
    punchsMois,
    punchsActifs,
    punchsTermines30j,
    employesActifs,
    devisMois,
    devisDecides90j,
    devisPipeline,
    facturesMois,
    paiementsRecusMois,
    facturesToutes,
    depensesMois,
    billsMois,
  ] = await Promise.all([
    (await prismaOrg()).db.lead.count({ where: { archivedAt: null } }),
    (await prismaOrg()).db.lead.groupBy({ by: ["engagementStatus"], _count: true, where: { archivedAt: null } }),
    (await prismaOrg()).db.lead.count({ where: { createdAt: { gte: mois } } }),
    (await prismaOrg()).db.lead.count({ where: { createdAt: { gte: moisDernier, lt: mois } } }),
    (await prismaOrg()).db.lead.findMany({
      where: { createdAt: { gte: j30 }, messages: { some: {} } },
      select: {
        createdAt: true,
        messages: { orderBy: { createdAt: "asc" }, select: { direction: true, createdAt: true, channel: true } },
      },
      take: 300,
    }),
    (await prismaOrg()).db.appointment.count({ where: { statut: "CONFIRME", dateHeure: { gte: now } } }),
    (await prismaOrg()).db.lead.count({ where: { optOut: true } }),
    (await prismaOrg()).db.leadMessage.count({ where: { aiGenerated: true, direction: "OUTBOUND", createdAt: { gte: daysAgo(7) } } }),
    prismaPourOrg(prisma, await getOrgId()).project.groupBy({ by: ["status"], _count: true }),
    prismaPourOrg(prisma, await getOrgId()).project.count({ where: { status: "EN_COURS", dateFin: { lt: now } } }),
    prismaPourOrg(prisma, await getOrgId()).scheduleTask.findMany({
      where: { project: { status: "EN_COURS" } },
      select: { progression: true },
    }),
    prismaPourOrg(prisma, await getOrgId()).todo.count({ where: { statut: { not: "FAIT" } } }),
    prismaPourOrg(prisma, await getOrgId()).todo.count({ where: { statut: { not: "FAIT" }, echeance: { lt: now } } }),
    prismaPourOrg(prisma, await getOrgId()).timeClockEntry.findMany({
      where: { clockIn: { gte: sem }, heuresTravaillees: { not: null } },
      select: { heuresTravaillees: true, resourceId: true, resource: { select: { coutHoraire: true } } },
    }),
    prismaPourOrg(prisma, await getOrgId()).timeClockEntry.findMany({
      where: { clockIn: { gte: mois }, heuresTravaillees: { not: null } },
      select: { heuresTravaillees: true, resource: { select: { coutHoraire: true } } },
    }),
    prismaPourOrg(prisma, await getOrgId()).timeClockEntry.count({ where: { clockOut: null } }),
    prismaPourOrg(prisma, await getOrgId()).timeClockEntry.findMany({
      where: { clockOut: { not: null }, clockIn: { gte: j30 } },
      select: { approved: true },
    }),
    prismaPourOrg(prisma, await getOrgId()).resource.count({ where: { actif: true, type: "EMPLOYE" } }),
    (await prismaOrg()).db.quote.findMany({
      where: { updatedAt: { gte: mois }, status: { in: ["ENVOYE", "ACCEPTE"] } },
      select: { status: true, total: true },
    }),
    (await prismaOrg()).db.quote.findMany({
      where: { updatedAt: { gte: j90 }, status: { in: ["ACCEPTE", "REFUSE", "EXPIRE"] } },
      select: { status: true, createdAt: true, updatedAt: true },
    }),
    (await prismaOrg()).db.quote.aggregate({
      _sum: { total: true },
      where: { status: { in: ["BROUILLON", "ENVOYE"] } },
    }),
    prismaPourOrg(prisma, await getOrgId()).invoice.aggregate({
      _sum: { sousTotal: true },
      where: { statut: { notIn: [...STATUTS_FACTURE_EXCLUS] }, date: { gte: mois } },
    }),
    prismaPourOrg(prisma, await getOrgId()).payment.aggregate({
      _sum: { montant: true },
      where: { sens: "RECU", date: { gte: mois } },
    }),
    prismaPourOrg(prisma, await getOrgId()).invoice.findMany({
      where: { statut: { notIn: [...STATUTS_FACTURE_EXCLUS] } },
      select: { total: true, payments: { select: { montant: true } } },
    }),
    prismaPourOrg(prisma, await getOrgId()).expense.aggregate({ _sum: { montant: true }, where: { date: { gte: mois } } }),
    prismaPourOrg(prisma, await getOrgId()).bill.aggregate({
      _sum: { sousTotal: true },
      where: { statut: { not: "BROUILLON" }, date: { gte: mois } },
    }),
  ]);

  // ── Temps de réponse leads ──────────────────────────────────────────────────
  // 1) premier contact (L2A-42) : création du lead → premier texto OU courriel sortant, en heures ouvrables (8 h – 20 h, Québec)
  const premieresReponses: number[] = [];
  const premieresParCanal: { SMS: number[]; EMAIL: number[] } = { SMS: [], EMAIL: [] };
  // 2) en conversation : message entrant → sortant suivant
  const reponsesConversation: number[] = [];
  for (const lead of leadsRecentsAvecMessages) {
    const firstOut = lead.messages.find((m) => m.direction === "OUTBOUND");
    if (firstOut) {
      const delta = firstOut.createdAt.getTime() - lead.createdAt.getTime();
      if (delta >= 0 && delta < 7 * 86400000) {
        const ouvrable = msOuvrables(lead.createdAt, firstOut.createdAt);
        premieresReponses.push(ouvrable);
        if (firstOut.channel === "SMS" || firstOut.channel === "EMAIL") premieresParCanal[firstOut.channel].push(ouvrable);
      }
    }
    let lastIn: Date | null = null;
    for (const m of lead.messages) {
      if (m.direction === "INBOUND") lastIn = m.createdAt;
      else if (lastIn) {
        const delta = m.createdAt.getTime() - lastIn.getTime();
        if (delta >= 0 && delta < 2 * 86400000) reponsesConversation.push(delta);
        lastIn = null;
      }
    }
  }
  const avg = (arr: number[]) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
  const premiereReponseMs = mediane(premieresReponses);
  const enMin = (ms: number | null) => (ms !== null ? Math.round(ms / 60000) : null);
  const reponseConvMs = avg(reponsesConversation);

  const gagnes90j = await (await prismaOrg()).db.lead.count({
    where: { createdAt: { gte: j90 }, OR: [{ engagementStatus: "GAGNE" }, { clientId: { not: null } }] },
  });
  const leads90j = await (await prismaOrg()).db.lead.count({ where: { createdAt: { gte: j90 } } });

  // ── Équipe ──────────────────────────────────────────────────────────────────
  const parEmploye = new Map<string, number>();
  let heuresSemaine = 0;
  for (const e of punchsSemaine) {
    const h = Number(e.heuresTravaillees ?? 0);
    heuresSemaine += h;
    parEmploye.set(e.resourceId, (parEmploye.get(e.resourceId) ?? 0) + h);
  }
  const coutSemaine = coutMainOeuvre(punchsSemaine);
  const heuresSuppSemaine = Array.from(parEmploye.values()).reduce(
    (s, h) => s + Math.max(0, h - 40),
    0,
  );
  const approuves = punchsTermines30j.filter((e) => e.approved).length;

  // ── Ventes ──────────────────────────────────────────────────────────────────
  const acceptes90 = devisDecides90j.filter((q) => q.status === "ACCEPTE");
  const delais = acceptes90
    .map((q) => q.updatedAt.getTime() - q.createdAt.getTime())
    .filter((d) => d > 0);

  // ── Finance ─────────────────────────────────────────────────────────────────
  // Marge sur le chiffre d'affaires HORS TAXES (les taxes perçues ne sont pas un revenu).
  const factureMois = Number(facturesMois._sum?.sousTotal ?? 0);
  const comptesClients = facturesToutes.reduce((s, f) => {
    const paye = f.payments.reduce((a, p) => a + Number(p.montant), 0);
    return s + Math.max(0, Number(f.total) - paye);
  }, 0);
  const depensesMoisNum = Number(depensesMois._sum?.montant ?? 0) + Number(billsMois._sum?.sousTotal ?? 0);

  // Coût M.O. du mois = somme, pointage par pointage, des heures × coût de l'employé (65 $/h si inconnu).
  const heuresMoisNum = punchsMois.reduce((s, e) => s + Number(e.heuresTravaillees ?? 0), 0);
  const coutMoMois = coutMainOeuvre(punchsMois);

  const margeBrute = factureMois > 0 ? ((factureMois - depensesMoisNum - coutMoMois) / factureMois) * 100 : null;

  return {
    generatedAt: now.toISOString(),
    leads: {
      total: leadsTotal,
      nouveauxMois: leadsMois,
      nouveauxMoisDernier: leadsMoisDernier,
      parStatut: Object.fromEntries(leadsParStatut.map((r) => [r.engagementStatus, r._count])),
      tempsPremiereReponseMin: enMin(premiereReponseMs),
      premierContactParCanalMin: { SMS: enMin(mediane(premieresParCanal.SMS)), EMAIL: enMin(mediane(premieresParCanal.EMAIL)) },
      tempsReponseConversationMin: reponseConvMs !== null ? Math.round(reponseConvMs / 60000) : null,
      tauxConversionPct: leads90j > 0 ? Math.round((gagnes90j / leads90j) * 100) : null,
      rdvAVenir,
      optOuts,
      conversationsActives:
        leadsParStatut.find((r) => r.engagementStatus === "EN_CONVERSATION")?._count ?? 0,
      messagesIa7j,
    },
    projets: {
      parStatut: Object.fromEntries(projetsParStatut.map((r) => [r.status, r._count])),
      enRetard: projetsEnRetard,
      completionMoyennePct: tachesGantt.length
        ? Math.round(tachesGantt.reduce((s, t) => s + t.progression, 0) / tachesGantt.length)
        : null,
      tachesOuvertes: todosOuverts,
      tachesEnRetard: todosEnRetard,
    },
    equipe: {
      heuresSemaine: Math.round(heuresSemaine * 100) / 100,
      heuresSuppSemaine: Math.round(heuresSuppSemaine * 100) / 100,
      coutSemaine: Math.round(coutSemaine * 100) / 100,
      heuresMois: Math.round(heuresMoisNum * 100) / 100,
      punchsActifs,
      tauxApprobationPct: punchsTermines30j.length
        ? Math.round((approuves / punchsTermines30j.length) * 100)
        : null,
      employesActifs,
    },
    ventes: {
      devisEnvoyesMois: devisMois.length,
      devisAcceptesMois: devisMois.filter((q) => q.status === "ACCEPTE").length,
      valeurAccepteeMois: devisMois
        .filter((q) => q.status === "ACCEPTE")
        .reduce((s, q) => s + Number(q.total), 0),
      tauxAcceptationPct: devisDecides90j.length
        ? Math.round((acceptes90.length / devisDecides90j.length) * 100)
        : null,
      valeurPipeline: Number(devisPipeline._sum?.total ?? 0),
      delaiAcceptationJours: delais.length
        ? Math.round(delais.reduce((s, d) => s + d, 0) / delais.length / 86400000)
        : null,
    },
    finance: {
      factureMois,
      encaisseMois: Number(paiementsRecusMois._sum?.montant ?? 0),
      comptesClients: Math.round(comptesClients * 100) / 100,
      depensesMois: depensesMoisNum,
      coutMoMois: Math.round(coutMoMois * 100) / 100,
      margeBruteMoisPct: margeBrute !== null ? Math.round(margeBrute) : null,
    },
  };
}

/** Formatte une durée en minutes → texte FR lisible (« 12 min », « 3,2 h »). */
export function formatMinutes(min: number | null): string {
  if (min === null) return "—";
  if (min < 60) return `${min} min`;
  return `${(min / 60).toFixed(1).replace(".", ",")} h`;
}
