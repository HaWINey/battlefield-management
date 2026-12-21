import { ChargeEquipe } from "@/components/sante-projets/charge-equipe";
import Link from "next/link";
import { LienAdresse } from "@/components/liens-contact";
import { AlertTriangle, CalendarDays, CalendarRange, ChevronRight, Rss } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { requireUser, isOfficeOrAbove } from "@/lib/session";
import { colorFromId, formatDateShort } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OngletsAvecAdresse } from "./onglets-avec-adresse";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { conflitsRessources } from "@/lib/planification/conflits";
import { CalendarClient } from "@/components/gantt/calendar-client";
import { evenementsPlanification } from "@/lib/planification/evenements";
import type { MembreEquipe } from "@/lib/planification/evenements-types";
import { ResourceManager } from "./resource-manager";
import { getUsersForSelect } from "@/lib/queries";
import { toTodoItem, todoLinkInclude } from "@/lib/todo-data";
import { TodoQuickAdd } from "@/components/todos/todo-quick-add";
import { TodosView } from "../taches/todos-view";
import { RemindersPanel, type ReminderItem } from "@/components/reminders-panel";
import { getCalendarToken } from "@/lib/ics";
import { AvailabilityManager } from "../agenda/availability-manager";
import { DeplacementsManager } from "./deplacements-manager";
import { lireConfigDeplacements } from "@/lib/deplacements/config";
import { evenementsAgendaNonVus } from "@/lib/agenda/serveur";
import { peutAssignerAutres } from "@/lib/agenda/visibilite";
import { NouveauxEvenements } from "./nouveaux-evenements";
import { RegenererJetonCalendrier } from "./regenerer-jeton-calendrier";
import { urlApp } from "@/lib/config/url-app";

const ONGLETS = ["calendrier", "lookahead", "chantiers", "taches", "agenda", "ressources", "charge"];

export default async function PlanificationPage({ searchParams }: { searchParams?: { onglet?: string } }) {
  const { db } = await prismaOrg();
  const user = await requireUser();
  const canManage = isOfficeOrAbove(user.role);

  const tasks = await db.scheduleTask.findMany({
    orderBy: { dateDebut: "asc" },
    include: { project: { select: { id: true, name: true } } },
  });

  const resources = await db.resource.findMany({
    where: { actif: true },
    orderBy: { nom: "asc" },
  });

  // Calendrier : tâches, RDV avec la personne qui y va, blocs de déplacement (lib/planification/evenements.ts).
  const [{ evenements: events, bureauConfigure }, equipeBrute, nonVus, horaires] = await Promise.all([
    evenementsPlanification(user),
    getUsersForSelect(),
    evenementsAgendaNonVus(user.id),
    db.availabilityRule.findMany({ where: { actif: true }, select: { jourSemaine: true, heureDebut: true, heureFin: true, typeRdv: true, userId: true } }),
  ]);
  const fmtNonVu = new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });
  const fmtNonVuJour = new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" });
  const nouveaux = nonVus.map(({ evenement: e }) => ({
    id: e.id,
    titre: e.titre,
    quand: `${(e.journeeEntiere ? fmtNonVuJour : fmtNonVu).format(e.debut)}${e.recFreq ? " (se répète)" : ""}`,
    par: e.createur?.name ?? null,
  }));
  const equipe: MembreEquipe[] = equipeBrute.map((u) => ({ id: u.id, nom: u.label, couleur: colorFromId(u.id) }));

  // Création rapide de RDV (clic sur un créneau) : leads récents proposés d'office ; les autres se cherchent dans la
  // fenêtre (L2A-14, recherche côté serveur : avant, seuls ces 100 leads étaient accessibles).
  const leadsForRdv = canManage
    ? await (await prismaOrg()).db.lead.findMany({
        where: { archivedAt: null, stage: { notIn: ["GAGNE", "PERDU", "FINI"] } },
        orderBy: { updatedAt: "desc" },
        select: { id: true, title: true },
        take: 30,
      })
    : [];

  // Lookahead : cette semaine et les 2 suivantes, du lundi au dimanche. « Aujourd'hui » = jour de Québec, à minuit UTC
  // comme les dates des tâches (le serveur tourne en UTC : le soir, les tâches du jour disparaissaient, L2A-22).
  const pq = partiesQuebec(new Date());
  const today = new Date(Date.UTC(pq.annee, pq.mois - 1, pq.jour));
  const lundi = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86_400_000);
  const horizon = new Date(lundi.getTime() + 21 * 86_400_000 - 1);

  const lookahead = tasks.filter((t) => t.dateFin >= today && t.dateDebut <= horizon);
  const weeks: { label: string; items: typeof lookahead }[] = [
    { label: "Cette semaine", items: [] },
    { label: "Semaine prochaine", items: [] },
    { label: "Dans 2 semaines", items: [] },
  ];
  for (const t of lookahead) {
    const start = t.dateDebut < today ? today : t.dateDebut;
    const diffDays = Math.floor((start.getTime() - lundi.getTime()) / (1000 * 60 * 60 * 24));
    const idx = Math.min(2, Math.max(0, Math.floor(diffDays / 7)));
    weeks[idx].items.push(t);
  }

  const projects = await db.project.findMany({
    where: { scheduleTasks: { some: {} } },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { scheduleTasks: true } } },
  });

  // Tâches data
  const [todos, users, reminders] = await Promise.all([
    db.todo.findMany({
      orderBy: [{ statut: "asc" }, { echeance: "asc" }, { createdAt: "desc" }],
      include: todoLinkInclude,
    }),
    canManage ? getUsersForSelect() : Promise.resolve([]),
    db.reminder.findMany({
      orderBy: { rappelAt: "asc" },
      include: { project: true, lead: true, quote: true, todo: true },
    }),
  ]);

  const todoItems = todos.map((t) => ({
    ...toTodoItem(t),
    assignedToId: t.assignedToId,
  }));

  const reminderItems: ReminderItem[] = reminders.map((r) => {
    let contextLabel: string | null = null;
    let contextHref: string | null = null;
    if (r.project) {
      contextLabel = r.project.name;
      contextHref = `/projets/${r.project.id}`;
    } else if (r.lead) {
      contextLabel = r.lead.title;
      contextHref = `/leads/${r.lead.id}`;
    } else if (r.quote) {
      contextLabel = r.quote.numero;
      contextHref = `/devis/${r.quote.id}`;
    } else if (r.todo) {
      contextLabel = r.todo.titre;
      contextHref = `/planification`;
    }
    return {
      id: r.id,
      rappelAt: r.rappelAt.toISOString(),
      message: r.message,
      contextLabel,
      contextHref,
    };
  });

  // Agenda data (office only)
  type ApptWithLead = Awaited<ReturnType<typeof prisma.appointment.findMany<{ include: { lead: { select: { id: true; title: true } } } }>>>[number];
  let agendaData: {
    rules: Awaited<ReturnType<typeof prisma.availabilityRule.findMany>>;
    deplacements: Awaited<ReturnType<typeof lireConfigDeplacements>>;
    appts: ApptWithLead[];
    httpsUrl: string;
    webcalUrl: string;
  } | null = null;

  if (canManage) {
    const [rules, appts, token, deplacements] = await Promise.all([
      (await prismaOrg()).db.availabilityRule.findMany(),
      (await prismaOrg()).db.appointment.findMany({
        where: { dateHeure: { gte: new Date() }, statut: { in: ["CONFIRME", "COMPLETE"] } },
        include: { lead: { select: { id: true, title: true } } },
        orderBy: { dateHeure: "asc" },
        take: 50,
      }),
      getCalendarToken(),
      lireConfigDeplacements(),
    ]);
    const base = urlApp();
    const httpsUrl = `${base}/api/calendar/${token}`;
    const webcalUrl = httpsUrl.replace(/^https?:/, "webcal:");
    agendaData = { rules, appts, httpsUrl, webcalUrl, deplacements };
  }

  // Conflits de ressources des 14 prochains jours (L2A-20) : entre projets et avec les congés. Signal seulement.
  const conflits = canManage ? await conflitsRessources(new Date(), new Date(Date.now() + 13 * 86_400_000)).catch(() => []) : [];
  const fmtJour = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" });

  const fmt = new Intl.DateTimeFormat("fr-CA", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Toronto",
  });

  return (
    <div>
      <PageHeader
        title="Planification"
        description="Calendrier multi-chantiers, lookahead, tâches et agenda"
      >
        {canManage && (
          <Link href="/planification/jour" className="inline-flex min-h-10 items-center gap-1 rounded-full border bg-card px-4 text-sm font-medium hover:bg-muted">
            <CalendarDays className="h-4 w-4" />
            Tableau du jour
          </Link>
        )}
      </PageHeader>

      <OngletsAvecAdresse initial={searchParams?.onglet ?? "calendrier"} valides={canManage ? ONGLETS : ONGLETS.filter((o) => !["agenda", "ressources", "charge"].includes(o))}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="calendrier">Calendrier</TabsTrigger>
          <TabsTrigger value="lookahead">Lookahead 3 semaines</TabsTrigger>
          <TabsTrigger value="chantiers">Échéanciers</TabsTrigger>
          <TabsTrigger value="taches">Tâches</TabsTrigger>
          {canManage && <TabsTrigger value="agenda">Agenda</TabsTrigger>}
          {canManage && <TabsTrigger value="ressources">Ressources</TabsTrigger>}
          {canManage && <TabsTrigger value="charge">Charge de l&apos;équipe</TabsTrigger>}
        </TabsList>

        {canManage && (
          <TabsContent value="charge">
            {conflits.length > 0 && (
              <div className="mb-4 rounded-md border border-destructive bg-destructive-doux p-3 text-sm text-destructive" data-conflits-ressources>
                <p className="mb-1 flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4" /> {conflits.length} conflit{conflits.length > 1 ? "s" : ""} de ressources (entre projets ou avec un congé)
                </p>
                <ul className="list-disc space-y-0.5 pl-6">
                  {conflits.slice(0, 30).map((c, i) => (
                    <li key={i}>
                      {c.du === c.au ? fmtJour(c.du) : `${fmtJour(c.du)} au ${fmtJour(c.au)}`} · {c.texte}{" "}
                      <Link href={`/projets/${c.tache.projectId}`} className="underline">voir</Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ChargeEquipe nbJours={14} />
          </TabsContent>
        )}

        <TabsContent value="calendrier">
          <NouveauxEvenements items={nouveaux} />
          <CalendarClient events={events} leads={leadsForRdv} canManage={canManage} equipe={equipe} bureauConfigure={bureauConfigure} moi={user.id} peutAssignerAutres={peutAssignerAutres(user.role)} horaires={horaires} />
        </TabsContent>

        <TabsContent value="lookahead">
          <div className="grid gap-4 md:grid-cols-3">
            {weeks.map((w) => (
              <Card key={w.label}>
                <CardHeader>
                  <CardTitle className="text-base">{w.label}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {w.items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Rien de prévu.</p>
                  ) : (
                    w.items.map((t) => (
                      <Link
                        key={t.id}
                        href={`/projets/${t.projectId}`}
                        className="block rounded-md border-l-4 bg-muted/40 p-2 hover:bg-muted"
                        style={{ borderColor: t.couleur || colorFromId(t.projectId) }}
                      >
                        <p className="text-sm font-medium">{t.nom}</p>
                        <p className="text-xs text-muted-foreground">
                          {t.project.name} · {formatDateShort(t.dateDebut)} →{" "}
                          {formatDateShort(t.dateFin)}
                        </p>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="chantiers">
          <Card>
            <CardContent className="p-0">
              {projects.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Aucun chantier avec échéancier.
                </p>
              ) : (
                <ul className="divide-y">
                  {projects.map((p) => (
                    <li key={p.id}>
                      <Link
                        href={`/projets/${p.id}`}
                        className="flex items-center justify-between p-4 hover:bg-muted/50"
                      >
                        <span className="flex items-center gap-2">
                          <CalendarRange
                            className="h-4 w-4"
                            style={{ color: colorFromId(p.id) }}
                          />
                          <span className="font-medium">{p.name}</span>
                        </span>
                        <span className="flex items-center gap-2 text-sm text-muted-foreground">
                          {p._count.scheduleTasks} tâches
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="taches">
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Ajouter une tâche</CardTitle>
                </CardHeader>
                <CardContent>
                  <TodoQuickAdd users={canManage ? users : undefined} moiId={user.id} />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-6">
                  <TodosView todos={todoItems} currentUserId={user.id} />
                </CardContent>
              </Card>
            </div>

            <Card className="lg:col-span-1">
              <CardHeader>
                <CardTitle>Rappels</CardTitle>
              </CardHeader>
              <CardContent>
                <RemindersPanel reminders={reminderItems} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {canManage && agendaData && (
          <TabsContent value="agenda">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-6">
                <AvailabilityManager rules={agendaData.rules} equipe={equipe} />
                <DeplacementsManager config={agendaData.deplacements} />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Rss className="h-4 w-4" /> S&apos;abonner au calendrier
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-muted-foreground">
                    Ajoute ce calendrier — les RDV apparaîtront et se mettront à jour automatiquement.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(agendaData.httpsUrl)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
                    >
                      <CalendarDays className="h-4 w-4" /> Google Agenda
                    </a>
                    <a
                      href={agendaData.webcalUrl}
                      className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium"
                    >
                      <CalendarDays className="h-4 w-4" /> Apple Calendrier
                    </a>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">
                      URL du flux (pour ajouter manuellement via &quot;À partir de l&apos;URL&quot;) :
                    </p>
                    <code className="block break-all rounded-md border bg-muted/50 px-2 py-1 text-xs">
                      {agendaData.httpsUrl}
                    </code>
                  </div>
                  {(user.role === "SUPERADMIN" || user.role === "ADMIN") && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <RegenererJetonCalendrier />
                      <span className="text-xs text-muted-foreground">Si l&apos;adresse a été partagée par erreur.</span>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card className="mt-6">
              <CardHeader>
                <CardTitle>Prochains rendez-vous</CardTitle>
              </CardHeader>
              <CardContent>
                {agendaData.appts.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    Aucun rendez-vous à venir.
                  </p>
                ) : (
                  <ul className="divide-y">
                    {agendaData.appts.map((a) => (
                      <li
                        key={a.id}
                        className="flex items-center justify-between gap-3 py-2 text-sm"
                      >
                        <span>
                          <strong>{fmt.format(a.dateHeure)}</strong> ·{" "}
                          <Link
                            href={`/conversations/${a.lead.id}`}
                            className="hover:underline"
                          >
                            {a.lead.title}
                          </Link>
                        </span>
                        <span className="text-muted-foreground">
                          {a.adresse ? <LienAdresse adresse={a.adresse} /> : a.type}
                          {a.dureeMin ? ` · ${a.dureeMin} min` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canManage && (
          <TabsContent value="ressources">
            <Card>
              <CardHeader>
                <CardTitle>Équipes & équipements</CardTitle>
              </CardHeader>
              <CardContent>
                <ResourceManager
                  resources={resources.map((r) => ({ id: r.id, nom: r.nom, type: r.type }))}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </OngletsAvecAdresse>
    </div>
  );
}
