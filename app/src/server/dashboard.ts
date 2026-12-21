import { prisma, sqlOrg } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { toTodoItem, todoLinkInclude } from "@/lib/todo-data";
import { lireRetraits } from "@/lib/a-faire-retraits";
import { splitOvertime } from "@/lib/timeclock";
import type { TodoItem } from "@/components/todos/todo-list";
import type { Role } from "@prisma/client";

export interface WeeklyLaborRow {
  id: string;
  nom: string;
  reg: number;
  supp: number;
  cost: number;
}

export interface Alert {
  kind: "reminder" | "devis" | "lead" | "tache" | "chantier" | "rdv";
  label: string;
  href: string;
  date?: string;
}

/** Action concrète à poser (rappeler, faire la soumission, relancer…). */
export interface ActionItem {
  /** Clé stable de la situation (type + fiche + date) : sert à la RETIRER de la carte. */
  cle: string;
  kind: "soumission" | "rappeler" | "relancer" | "rdv" | "rappel" | "soustraitant";
  label: string;
  href: string;
  date?: string;
  retard: boolean;
}

export interface MonthlyRevenueRow {
  mois: string; // "2026-07"
  revenu: number; // comptes PRODUITS comptabilisés (crédit − débit)
  depenses: number; // comptes CHARGES comptabilisés (débit − crédit)
  profit: number;
}

export interface ProjetEnCoursRow {
  id: string;
  name: string;
  client: string;
  budget: number | null;
  couts: number; // factures fournisseurs + dépenses rattachées au projet
  dateFin: string | null;
}

export interface ActivityFeedItem {
  id: string;
  contenu: string;
  createdAt: string;
  userName: string | null;
  contextLabel: string | null;
  contextHref: string | null;
}

export interface DashboardData {
  myTodos: TodoItem[];
  alerts: Alert[];
  actions: ActionItem[];
  monthlyRevenue: MonthlyRevenueRow[];
  projetsEnCoursList: ProjetEnCoursRow[];
  revenue: {
    revenuThisMonth: number;
    revenuLastMonth: number;
    depensesThisMonth: number;
    profitThisMonth: number;
    pipelineValue: number;
  };
  kpis: {
    leadsActifs: number;
    projetsEnCours: number;
    devisEnAttente: number;
    chantiersEnRetard: number;
    chargeSemaine: number;
  };
  weeklyLabor: WeeklyLaborRow[];
  weeklyLaborTotal: { hours: number; cost: number };
  recent: ActivityFeedItem[];
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Probabilité par étape pour pondérer la valeur du pipeline.
const STAGE_WEIGHT: Record<string, number> = {
  NOUVEAU: 0.1,
  CONTACTE: 0.3,
  APPEL_SANS_REPONSE: 0.2,
  SOUMISSION_A_FAIRE: 0.5,
  PROPOSITION_3D: 0.55,
  SOUMISSION: 0.6,
  CORRECTION_SOUMISSION: 0.6,
};

/**
 * `leger` (L10-03, page /dashboard) : saute les lectures que la page n'affiche pas (fil d'activité, résultat des 12 mois,
 * compteurs des KPI) → `recent` et `monthlyRevenue` vides, `revenue` et `kpis` à 0 sauf `pipelineValue` / `leadsActifs`.
 * `actions`, `alerts`, `myTodos`, `projetsEnCoursList`, `weeklyLabor*` sont identiques. L'outil MCP garde la version complète.
 */
export async function getDashboardData(userId: string, _role: Role, opts: { leger?: boolean } = {}): Promise<DashboardData> {
  const leger = !!opts.leger;
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const in7 = new Date(today);
  in7.setDate(in7.getDate() + 7);
  const staleThreshold = new Date(today);
  staleThreshold.setDate(staleThreshold.getDate() - 14);

  // Bornes de la semaine courante (lundi → dimanche).
  const weekStart = new Date(today);
  const dow = (weekStart.getDay() + 6) % 7;
  weekStart.setDate(weekStart.getDate() - dow);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const nextWeek = new Date(weekStart);
  nextWeek.setDate(nextWeek.getDate() + 7);

  const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);

  // Vitesse (passe 2) : un seul client `db` ; les 4 lectures des leads ouverts (pipeline, sans nouvelles, RDV à venir,
  // RDV passés) n'en font plus qu'une ; les fiches liées ne lisent que les colonnes affichées.
  const [
    myTodosRaw,
    dueReminders,
    quotesNear,
    leadsOuverts,
    overdueTasks,
    endingProjects,
    projetsEnCours,
    devisEnAttente,
    chantiersEnRetard,
    chargeSemaine,
    recentActivities,
    weekEntries,
    clientsRdv,
    sousTraitantsARelancer,
    resultatsParMois,
    projetsEnCoursDetail,
    billsParProjet,
    depensesParProjet,
    retires,
  ] = await Promise.all([
    db.todo.findMany({
      // Les miennes (principal OU co-assigné) + celles que j'ai créées pour d'autres (sinon elles « disparaissent »).
      // Tableau de bord = tâches admin / avant-projet seulement : celles d'un projet (plan généré ou ajoutées dans le
      // projet) restent dans le projet (demande de l'admin 2026-12-11).
      where: { statut: { not: "FAIT" }, projectId: null, OR: [{ assignedToId: userId }, { assignations: { some: { userId } } }, { createdById: userId }] },
      include: todoLinkInclude,
      orderBy: [{ echeance: "asc" }, { priorite: "desc" }],
      take: 60,
    }),
    db.reminder.findMany({
      where: { rappelAt: { lte: in7 }, envoye: false },
      include: { project: { select: { id: true } }, lead: { select: { id: true } }, quote: { select: { id: true } } },
      orderBy: { rappelAt: "asc" },
      take: 10,
    }),
    db.quote.findMany({
      where: { status: { in: ["ENVOYE", "BROUILLON"] }, dateValidite: { gte: today, lte: in7 } },
      select: { id: true, numero: true, dateValidite: true, client: { select: { name: true } }, lead: { select: { title: true } } },
    }),
    // Leads ouverts : pipeline + compte, « sans nouvelles » (dernière activité), RDV à venir et RDV passés (devis envoyés).
    db.lead.findMany({
      where: { stage: { notIn: ["GAGNE", "PERDU"] } },
      select: {
        id: true,
        title: true,
        stage: true,
        valeurEstimee: true,
        rdvAt: true,
        activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        quotes: { where: { status: { in: ["ENVOYE", "ACCEPTE"] } }, select: { updatedAt: true } },
      },
    }),
    db.scheduleTask.findMany({
      where: { dateFin: { lt: today }, progression: { lt: 100 } },
      select: { nom: true, projectId: true, dateFin: true, project: { select: { name: true } } },
      take: 15,
    }),
    db.project.findMany({
      where: { status: "EN_COURS", dateFin: { gte: today, lte: in7 } },
      select: { id: true, name: true, dateFin: true },
    }),
    leger ? 0 : db.project.count({ where: { status: "EN_COURS" } }),
    leger ? 0 : db.quote.count({ where: { status: "ENVOYE" } }),
    leger ? 0 : db.project.count({ where: { status: "EN_COURS", dateFin: { lt: today } } }),
    leger ? 0 : db.taskAssignment.count({
      where: { task: { dateDebut: { lte: weekEnd }, dateFin: { gte: weekStart } } },
    }),
    leger ? ([] as never) : db.activity.findMany({
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        contenu: true,
        createdAt: true,
        user: { select: { name: true } },
        client: { select: { id: true, name: true } },
        lead: { select: { id: true, title: true } },
        project: { select: { id: true, name: true } },
      },
    }),
    db.timeClockEntry.findMany({
      where: { clockOut: { not: null }, clockIn: { gte: weekStart, lt: nextWeek } },
      select: { resourceId: true, heuresTravaillees: true, resource: { select: { nom: true, coutHoraire: true } } },
    }),
    db.client.findMany({
      where: { rdvAt: { gte: now, lte: in7 } },
      select: { id: true, name: true, rdvAt: true },
      orderBy: { rdvAt: "asc" },
    }),
    // Sous-traitants dont la relance « garder le contact » est due.
    db.sousTraitant.findMany({
      where: { rappelContactAt: { lte: in7 }, statut: { not: "INACTIF" } },
      select: { id: true, nom: true, specialite: true, rappelContactAt: true },
      orderBy: { rappelContactAt: "asc" },
      take: 10,
    }),
    // Résultat réel par mois depuis le journal comptable (source de vérité :
    // écritures COMPTABILISE — les contrepassations s'annulent naturellement).
    leger ? ([] as never) : sqlOrg(organizationId).$queryRaw<{ mois: string; revenu: number; depenses: number }[]>`
      SELECT to_char(date_trunc('month', e."date"), 'YYYY-MM') AS mois,
             COALESCE(SUM(CASE WHEN a.type = 'PRODUITS' THEN l.credit - l.debit ELSE 0 END), 0)::float AS revenu,
             COALESCE(SUM(CASE WHEN a.type = 'CHARGES' THEN l.debit - l.credit ELSE 0 END), 0)::float AS depenses
      FROM "JournalLine" l
      JOIN "Account" a ON a.id = l."accountId"
      JOIN "JournalEntry" e ON e.id = l."journalEntryId"
      WHERE e.statut = 'COMPTABILISE'
        AND a.type IN ('PRODUITS', 'CHARGES')
        AND e."date" >= ${twelveMonthsAgo}
        AND l."organizationId" = ${organizationId} AND a."organizationId" = ${organizationId} AND e."organizationId" = ${organizationId}
      GROUP BY 1
    `,
    db.project.findMany({
      where: { status: "EN_COURS" },
      select: { id: true, name: true, budget: true, dateFin: true, client: { select: { name: true } } },
      orderBy: [{ dateFin: "asc" }],
    }),
    db.bill.groupBy({
      by: ["projectId"],
      _sum: { sousTotal: true },
      where: { projectId: { not: null } },
    }),
    db.expense.groupBy({
      by: ["projectId"],
      _sum: { montant: true },
      where: { projectId: { not: null } },
    }),
    // Éléments de la carte « À faire » retirés par CET utilisateur.
    lireRetraits(userId),
  ]);

  const openLeads = leadsOuverts;
  const staleLeads = leadsOuverts;
  // Mêmes listes qu'avant (filtres et ordre des anciennes requêtes séparées).
  const upcomingRdv = leadsOuverts
    .filter((l) => l.rdvAt && l.rdvAt >= now && l.rdvAt <= in7)
    .sort((a, b) => a.rdvAt!.getTime() - b.rdvAt!.getTime());
  const leadsRdvPasse = leadsOuverts
    .filter((l) => l.rdvAt && l.rdvAt < now)
    .sort((a, b) => b.rdvAt!.getTime() - a.rdvAt!.getTime())
    .slice(0, 25);

  // Heures & coûts de main-d'œuvre de la semaine, par employé.
  const laborMap = new Map<string, { id: string; nom: string; cout: number; hours: number }>();
  for (const e of weekEntries) {
    const h = e.heuresTravaillees ? Number(e.heuresTravaillees) : 0;
    const cur =
      laborMap.get(e.resourceId) ??
      { id: e.resourceId, nom: e.resource.nom, cout: e.resource.coutHoraire ? Number(e.resource.coutHoraire) : 0, hours: 0 };
    cur.hours += h;
    laborMap.set(e.resourceId, cur);
  }
  let weekHoursTotal = 0;
  let weekCostTotal = 0;
  const weeklyLabor: WeeklyLaborRow[] = Array.from(laborMap.values())
    .map((v) => {
      const s = splitOvertime(v.hours);
      const cost = round2(s.regular * v.cout + s.supp * v.cout * 1.5);
      weekHoursTotal += v.hours;
      weekCostTotal += cost;
      return { id: v.id, nom: v.nom, reg: s.regular, supp: s.supp, cost };
    })
    .sort((a, b) => b.reg + b.supp - (a.reg + a.supp));

  // ── Actions à poser (carte « À faire ») ────────────────────────────────────
  const actions: ActionItem[] = [];

  // Soumission à préparer : le RDV est passé, aucun devis envoyé depuis.
  const leadsSoumissionAFaire = new Set<string>();
  for (const l of leadsRdvPasse) {
    if (!l.rdvAt) continue;
    const envoyeeDepuis = l.quotes.some((q) => q.updatedAt > l.rdvAt!);
    if (envoyeeDepuis) continue;
    leadsSoumissionAFaire.add(l.id);
    actions.push({
      cle: `soumission:${l.id}:${l.rdvAt.toISOString()}`,
      kind: "soumission",
      label: `Faire la soumission pour ${l.title} (RDV passé)`,
      href: `/leads/${l.id}`,
      date: l.rdvAt.toISOString(),
      retard: true,
    });
  }
  for (const r of dueReminders) {
    let href = "/taches";
    if (r.project) href = `/projets/${r.project.id}`;
    else if (r.lead) href = `/leads/${r.lead.id}`;
    else if (r.quote) href = `/devis/${r.quote.id}`;
    actions.push({
      cle: `rappel:${r.id}:${r.rappelAt.toISOString()}`,
      kind: "rappel",
      label: r.message ?? "Rappel",
      href,
      date: r.rappelAt.toISOString(),
      retard: r.rappelAt < now,
    });
  }
  for (const l of staleLeads) {
    if (leadsSoumissionAFaire.has(l.id)) continue; // déjà couvert par « faire la soumission »
    const last = l.activities[0]?.createdAt;
    if (!last || last < staleThreshold) {
      actions.push({
        cle: `rappeler:${l.id}:${last?.toISOString() ?? "aucune"}`,
        kind: "rappeler",
        label: `Rappeler ${l.title} — sans nouvelles depuis 14 jours ou plus`,
        href: `/leads/${l.id}`,
        retard: true,
      });
    }
  }
  for (const q of quotesNear) {
    actions.push({
      cle: `relancer:${q.id}:${q.dateValidite?.toISOString() ?? ""}`,
      kind: "relancer",
      label: `Relancer ${q.client?.name ?? q.lead?.title ?? "le client"} — devis ${q.numero} expire bientôt`,
      href: `/devis/${q.id}`,
      date: q.dateValidite?.toISOString(),
      retard: false,
    });
  }
  for (const l of upcomingRdv) {
    actions.push({
      cle: `rdv:${l.id}:${l.rdvAt?.toISOString() ?? ""}`,
      kind: "rdv",
      label: `RDV : ${l.title}`,
      href: `/leads/${l.id}`,
      date: l.rdvAt?.toISOString(),
      retard: false,
    });
  }
  for (const c of clientsRdv) {
    actions.push({
      cle: `rdv-client:${c.id}:${c.rdvAt?.toISOString() ?? ""}`,
      kind: "rdv",
      label: `RDV client : ${c.name}`,
      href: `/clients/${c.id}`,
      date: c.rdvAt?.toISOString(),
      retard: false,
    });
  }
  for (const st of sousTraitantsARelancer) {
    actions.push({
      cle: `soustraitant:${st.id}:${st.rappelContactAt?.toISOString() ?? ""}`,
      kind: "soustraitant",
      label: `Reprendre contact avec ${st.nom} (sous-traitant · ${st.specialite})`,
      href: "/sous-traitants",
      date: st.rappelContactAt?.toISOString(),
      retard: !!st.rappelContactAt && st.rappelContactAt < now,
    });
  }
  // Éléments retirés par CET utilisateur (même situation) : masqués.
  const actionsVisibles = actions.filter((a) => !retires[a.cle]);
  // En retard d'abord, puis par date croissante (sans date = à la fin).
  actionsVisibles.sort((a, b) => {
    if (a.retard !== b.retard) return a.retard ? -1 : 1;
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date.localeCompare(b.date);
  });

  // ── Alertes chantier (colonne latérale) ────────────────────────────────────
  const alerts: Alert[] = [];
  for (const t of overdueTasks) {
    alerts.push({
      kind: "tache",
      label: `Tâche « ${t.nom} » (${t.project.name}) en dépassement`,
      href: `/projets/${t.projectId}`,
      date: t.dateFin.toISOString(),
    });
  }
  for (const p of endingProjects) {
    alerts.push({
      kind: "chantier",
      label: `Chantier « ${p.name} » se termine bientôt`,
      href: `/projets/${p.id}`,
      date: p.dateFin?.toISOString(),
    });
  }

  // ── Résultat par mois (12 derniers mois, trous comblés à zéro) ────────────
  const resultatMap = new Map(resultatsParMois.map((r) => [r.mois, r]));
  const monthlyRevenue: MonthlyRevenueRow[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mois = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const r = resultatMap.get(mois);
    const revenu = round2(r?.revenu ?? 0);
    const depenses = round2(r?.depenses ?? 0);
    monthlyRevenue.push({ mois, revenu, depenses, profit: round2(revenu - depenses) });
  }
  const moisCourant = monthlyRevenue[monthlyRevenue.length - 1];
  const moisDernier = monthlyRevenue[monthlyRevenue.length - 2];

  // ── Projets en cours avec coûts à date (factures fourn. + dépenses) ──────
  const coutsProjetMap = new Map<string, number>();
  for (const g of billsParProjet) {
    if (g.projectId) coutsProjetMap.set(g.projectId, Number(g._sum.sousTotal ?? 0));
  }
  for (const g of depensesParProjet) {
    if (g.projectId)
      coutsProjetMap.set(g.projectId, (coutsProjetMap.get(g.projectId) ?? 0) + Number(g._sum.montant ?? 0));
  }
  const projetsEnCoursList: ProjetEnCoursRow[] = projetsEnCoursDetail.map((p) => ({
    id: p.id,
    name: p.name,
    client: p.client.name,
    budget: p.budget != null ? Number(p.budget) : null,
    couts: round2(coutsProjetMap.get(p.id) ?? 0),
    dateFin: p.dateFin?.toISOString() ?? null,
  }));

  const pipelineValue = openLeads.reduce((acc, l) => {
    const w = STAGE_WEIGHT[l.stage] ?? 0;
    return acc + (l.valeurEstimee ? Number(l.valeurEstimee) * w : 0);
  }, 0);

  const recent: ActivityFeedItem[] = recentActivities.map((a) => {
    let contextLabel: string | null = null;
    let contextHref: string | null = null;
    if (a.project) {
      contextLabel = a.project.name;
      contextHref = `/projets/${a.project.id}`;
    } else if (a.client) {
      contextLabel = a.client.name;
      contextHref = `/clients/${a.client.id}`;
    } else if (a.lead) {
      contextLabel = a.lead.title;
      contextHref = `/leads/${a.lead.id}`;
    }
    return {
      id: a.id,
      contenu: a.contenu,
      createdAt: a.createdAt.toISOString(),
      userName: a.user?.name ?? null,
      contextLabel,
      contextHref,
    };
  });

  return {
    // Tableau de bord « Ma journée » (2026-12-02) : les avis du système (createdById et origine vides) et les appels de
    // signature vont dans la liste « Maintenant » ; ici, seulement les vraies tâches.
    myTodos: myTodosRaw.filter((t) => !(t.createdById == null && t.origine == null) && t.origine !== "SIGNATURE").slice(0, 20).map(toTodoItem),
    alerts,
    actions: actionsVisibles,
    monthlyRevenue,
    projetsEnCoursList,
    revenue: {
      revenuThisMonth: moisCourant?.revenu ?? 0,
      revenuLastMonth: moisDernier?.revenu ?? 0,
      depensesThisMonth: moisCourant?.depenses ?? 0,
      profitThisMonth: moisCourant?.profit ?? 0,
      pipelineValue,
    },
    kpis: {
      leadsActifs: openLeads.length,
      projetsEnCours,
      devisEnAttente,
      chantiersEnRetard,
      chargeSemaine,
    },
    weeklyLabor,
    weeklyLaborTotal: { hours: round2(weekHoursTotal), cost: round2(weekCostTotal) },
    recent,
  };
}
