import Link from "next/link";
import { Download, Users, Tablet } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { getUsersForSelect } from "@/lib/queries";
import { bornesJoursQuebec, splitOvertime, weekKey } from "@/lib/timeclock";
import { aujourdhuiQuebec, decalerJour, lundiDe } from "@/lib/fuseau-quebec";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { EtatVide } from "@/components/ui/etat-vide";
import { COLONNES_EMPLOYES, valeursEmploye } from "./employes-colonnes";
import { ActiveShifts, type ActiveShift } from "@/components/timeclock/active-shifts";
import { EntriesManager, type ManagedEntry } from "@/app/(app)/pointage/gestion/entries-manager";
import { EmployeeForm } from "@/app/(app)/admin/employes/employee-form";
import { TableauFlotte } from "./vehicules/tableau-flotte";

/** Semaine courante en jours de QUÉBEC (lundi → dimanche, AAAA-MM-JJ) : le conteneur est en UTC. */
function defaultRange() {
  const monday = lundiDe(aujourdhuiQuebec());
  return { monday, sunday: decalerJour(monday, 6) };
}
const jourOk = (j?: string) => (j && /^\d{4}-\d{2}-\d{2}$/.test(j) ? j : undefined);

export default async function EquipePage({
  searchParams,
}: {
  searchParams: { from?: string; to?: string };
}) {
  const user = await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const { monday, sunday } = defaultRange();
  const fromStr = jourOk(searchParams.from) ?? monday;
  const toStr = jourOk(searchParams.to) ?? sunday;
  // Pointages = instants : du lundi 0 h au lundi suivant 0 h exclu, heure de Québec.
  const bornes = bornesJoursQuebec(fromStr, toStr);
  const from = bornes.de!;
  const to = bornes.a!;

  const [activeRaw, completedRaw, projects, employees, users, vehicles] = await Promise.all([
    db.timeClockEntry.findMany({
      where: { clockOut: null },
      orderBy: { clockIn: "asc" },
      include: { resource: true, project: true, breaks: { where: { fin: null } } },
    }),
    db.timeClockEntry.findMany({
      where: { clockOut: { not: null }, clockIn: { gte: from, lt: to } },
      orderBy: { clockIn: "desc" },
      include: { resource: true, project: true },
    }),
    db.project.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.resource.findMany({
      where: { type: "EMPLOYE" },
      orderBy: { nom: "asc" },
      include: { user: true },
    }),
    getUsersForSelect(),
    db.vehicle.findMany({ select: { id: true } }),
  ]);

  const shifts: ActiveShift[] = activeRaw.map((e) => ({
    id: e.id,
    employeeId: e.resourceId,
    employeeNom: e.resource.nom,
    projectName: e.project?.name ?? null,
    clockIn: e.clockIn.toISOString(),
    onBreak: e.breaks.length > 0,
    withinGeofence: e.withinGeofence,
  }));

  const entries: ManagedEntry[] = completedRaw.map((e) => ({
    id: e.id,
    employeeId: e.resourceId,
    employeeNom: e.resource.nom,
    projectId: e.projectId,
    projectName: e.project?.name ?? null,
    clockIn: e.clockIn.toISOString(),
    clockOut: e.clockOut ? e.clockOut.toISOString() : null,
    heures: e.heuresTravaillees ? Number(e.heuresTravaillees) : null,
    approved: e.approved,
    withinGeofence: e.withinGeofence,
    clockInPhoto: e.clockInPhoto,
    clockOutPhoto: e.clockOutPhoto,
    note: e.note,
  }));

  const byEmployeeWeek = new Map<string, Map<string, number>>();
  for (const e of completedRaw) {
    const h = e.heuresTravaillees ? Number(e.heuresTravaillees) : 0;
    const emp = byEmployeeWeek.get(e.resource.nom) ?? new Map<string, number>();
    const wk = weekKey(e.clockIn);
    emp.set(wk, (emp.get(wk) ?? 0) + h);
    byEmployeeWeek.set(e.resource.nom, emp);
  }
  const summary = Array.from(byEmployeeWeek.entries())
    .map(([nom, weeks]) => {
      let reg = 0;
      let supp = 0;
      for (const wkHours of weeks.values()) {
        const s = splitOvertime(wkHours);
        reg += s.regular;
        supp += s.supp;
      }
      return { nom, reg: Math.round(reg * 100) / 100, supp: Math.round(supp * 100) / 100 };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom));


  return (
    <div>
      <PageHeader title="Équipe" description="Pointage, employés et kiosque" />

      <Tabs defaultValue="pointage">
        <TabsList>
          <TabsTrigger value="pointage">Pointage</TabsTrigger>
          <TabsTrigger value="employes">Employés ({employees.length})</TabsTrigger>
          <TabsTrigger value="vehicules">Véhicules ({vehicles.length})</TabsTrigger>
          <TabsTrigger value="kiosque">Kiosque</TabsTrigger>
        </TabsList>

        {/* Pointage */}
        <TabsContent value="pointage">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <form className="flex flex-wrap items-end gap-2" method="get">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Du</label>
                <Input type="date" name="from" defaultValue={fromStr} className="w-auto" />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">Au</label>
                <Input type="date" name="to" defaultValue={toStr} className="w-auto" />
              </div>
              <Button type="submit" variant="outline">
                Appliquer
              </Button>
            </form>
            <a href={`/api/export/pointage?from=${fromStr}&to=${toStr}`}>
              <Button variant="outline">
                <Download className="h-4 w-4" /> Export paie (CSV)
              </Button>
            </a>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <EntriesManager
                entries={entries}
                projects={projects}
                employees={employees.map((e) => ({ id: e.id, nom: e.nom }))}
              />
            </div>
            <div className="space-y-6 lg:col-span-1">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Users className="h-4 w-4" /> Au travail maintenant ({shifts.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ActiveShifts shifts={shifts} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Heures de la période</CardTitle>
                </CardHeader>
                <CardContent>
                  {summary.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">Aucune heure.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {summary.map((s) => (
                        <li key={s.nom} className="flex items-center justify-between">
                          <span>{s.nom}</span>
                          <span className="tabular-nums">
                            {(s.reg + s.supp).toFixed(2)} h
                            {s.supp > 0 && (
                              <span className="ml-1 text-warning">
                                (dont {s.supp.toFixed(2)} supp)
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Employés */}
        <TabsContent value="employes">
          <div className="mb-4 flex justify-end">
            <EmployeeForm users={users} />
          </div>
          <TableauDonnees
            data-tableau="employes"
            colonnes={COLONNES_EMPLOYES}
            recherche="Rechercher un employé…"
            exportCsv="employes"
            vide={<EtatVide icone={<Users />} titre="Aucun employé" phrase="Ajoutez-en pour activer le pointage." />}
            lignes={employees.map((e) => {
              const coutHoraire = e.coutHoraire ? Number(e.coutHoraire) : null;
              const v = valeursEmploye({ nom: e.nom, coutHoraire, nipDefini: !!e.pinHash, compte: e.user?.name ?? null, actif: e.actif });
              return {
                id: e.id,
                // Pas de ligne cliquable : la fenêtre de modification (portail) remonterait son clic jusqu'à la ligne.
                cellules: {
                  nom: { v: v.nom, aff: <Link href={`/equipe/employes/${e.id}`} className="font-medium hover:underline">{e.nom}</Link> },
                  cout: v.cout,
                  nip: { v: v.nip, aff: e.pinHash ? <Badge variant="success">Défini</Badge> : <Badge variant="muted">—</Badge> },
                  compte: v.compte,
                  statut: { v: v.statut, aff: e.actif ? <Badge variant="success">Actif</Badge> : <Badge variant="muted">Inactif</Badge> },
                  action: {
                    v: null,
                    aff: (
                      <EmployeeForm
                        users={users}
                        employee={{
                          id: e.id,
                          nom: e.nom,
                          coutHoraire,
                          userId: e.userId,
                          actif: e.actif,
                          hasPin: !!e.pinHash,
                          telephone: e.telephone,
                        }}
                      />
                    ),
                  },
                },
              };
            })}
          />
        </TabsContent>

        {/* Véhicules : tableau de la flotte (module Camions et santé-sécurité, vehicules/tableau-flotte.tsx). */}
        <TabsContent value="vehicules">
          <p className="mb-3 text-sm"><Link href="/equipe/vehicules" className="text-primary hover:underline">Ouvrir la page Flotte</Link></p>
          <TableauFlotte role={user.role} />
        </TabsContent>

        {/* Kiosque */}
        <TabsContent value="kiosque">
          <Card>
            <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
              <Tablet className="h-12 w-12 text-primary" />
              <div>
                <p className="text-lg font-semibold">Kiosque de pointage</p>
                <p className="text-sm text-muted-foreground">
                  Ouvrez le kiosque en plein écran sur une tablette au dépôt. Les employés
                  poinçonnent avec leur NIP.
                </p>
              </div>
              <Link href="/kiosque" target="_blank">
                <Button size="lg">
                  <Tablet className="h-5 w-5" /> Ouvrir le kiosque
                </Button>
              </Link>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
