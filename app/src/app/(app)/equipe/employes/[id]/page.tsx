import { notFound } from "next/navigation";
import Link from "next/link";
import { User as UserIcon, DollarSign, KeyRound, HardHat, Clock, ListChecks } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { getUsersForSelect } from "@/lib/queries";
import { splitOvertime, weekKey } from "@/lib/timeclock";
import { formatCAD, formatDateTime, formatDateShort } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmployeeForm } from "@/app/(app)/admin/employes/employee-form";

export default async function EmployeDetailPage({ params }: { params: { id: string } }) {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");

  const employee = await db.resource.findUnique({
    where: { id: params.id },
    include: { user: true },
  });
  if (!employee || employee.type !== "EMPLOYE") notFound();

  const [entries, taskAssignments, scheduleTasks, users] = await Promise.all([
    db.timeClockEntry.findMany({
      where: { resourceId: employee.id, clockOut: { not: null } },
      orderBy: { clockIn: "desc" },
      include: { project: true },
    }),
    db.taskAssignment.findMany({
      where: { resourceId: employee.id },
      include: { task: { include: { project: true } } },
    }),
    employee.userId
      ? db.scheduleTask.findMany({
          where: { assignedToUserId: employee.userId },
          include: { project: true },
        })
      : Promise.resolve([]),
    getUsersForSelect(),
  ]);

  const cout = employee.coutHoraire ? Number(employee.coutHoraire) : 0;

  // Heures par chantier + coût.
  const byProject = new Map<string, { name: string; projectId: string | null; heures: number }>();
  let totalHeures = 0;
  for (const e of entries) {
    const h = e.heuresTravaillees ? Number(e.heuresTravaillees) : 0;
    totalHeures += h;
    const key = e.projectId ?? "—";
    const cur = byProject.get(key) ?? { name: e.project?.name ?? "Sans chantier", projectId: e.projectId, heures: 0 };
    cur.heures += h;
    byProject.set(key, cur);
  }
  const projectRows = Array.from(byProject.values()).sort((a, b) => b.heures - a.heures);

  // Heures de la semaine courante (régulier/supp).
  const wkNow = weekKey(new Date());
  let weekHours = 0;
  for (const e of entries) {
    if (weekKey(e.clockIn) === wkNow) weekHours += e.heuresTravaillees ? Number(e.heuresTravaillees) : 0;
  }
  const weekSplit = splitOvertime(weekHours);

  // Tâches assignées (fusion : assigné direct + affectation de ressource).
  const taskMap = new Map<string, { nom: string; projectName: string | null; projectId: string | null; debut: Date; fin: Date }>();
  for (const a of taskAssignments) {
    taskMap.set(a.task.id, {
      nom: a.task.nom,
      projectName: a.task.project?.name ?? null,
      projectId: a.task.projectId,
      debut: a.task.dateDebut,
      fin: a.task.dateFin,
    });
  }
  for (const t of scheduleTasks) {
    taskMap.set(t.id, {
      nom: t.nom,
      projectName: t.project?.name ?? null,
      projectId: t.projectId,
      debut: t.dateDebut,
      fin: t.dateFin,
    });
  }
  const tasks = Array.from(taskMap.values()).sort((a, b) => a.debut.getTime() - b.debut.getTime());

  return (
    <div>
      <PageHeader title={employee.nom} description="Fiche employé">
        <EmployeeForm
          users={users}
          employee={{
            id: employee.id,
            nom: employee.nom,
            coutHoraire: cout || null,
            userId: employee.userId,
            actif: employee.actif,
            hasPin: !!employee.pinHash,
            telephone: employee.telephone,
          }}
        />
      </PageHeader>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <InfoCard icon={<UserIcon className="h-4 w-4" />} label="Compte mobile">
          {employee.user ? (
            <Link href="/reglages/utilisateurs" className="hover:underline">
              {employee.user.name}
            </Link>
          ) : (
            "Aucun (kiosque)"
          )}
        </InfoCard>
        <InfoCard icon={<DollarSign className="h-4 w-4" />} label="Coût horaire">
          {cout ? formatCAD(cout) : "—"}
        </InfoCard>
        <InfoCard icon={<KeyRound className="h-4 w-4" />} label="NIP kiosque">
          {employee.pinHash ? "Défini" : "—"}
        </InfoCard>
        <InfoCard icon={<Clock className="h-4 w-4" />} label="Cette semaine">
          {weekSplit.regular.toFixed(2)} h
          {weekSplit.supp > 0 && <span className="text-warning"> +{weekSplit.supp.toFixed(2)} supp</span>}
        </InfoCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardHat className="h-4 w-4" /> Chantiers travaillés
            </CardTitle>
          </CardHeader>
          <CardContent>
            {projectRows.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Aucune heure pointée.</p>
            ) : (
              <ul className="divide-y">
                {projectRows.map((p, i) => (
                  <li key={i} className="flex items-center justify-between py-2 text-sm">
                    {p.projectId ? (
                      <Link href={`/projets/${p.projectId}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                    ) : (
                      <span>{p.name}</span>
                    )}
                    <span className="tabular-nums">
                      {p.heures.toFixed(2)} h{cout > 0 ? ` · ${formatCAD(p.heures * cout)}` : ""}
                    </span>
                  </li>
                ))}
                <li className="flex items-center justify-between border-t pt-2 font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">
                    {totalHeures.toFixed(2)} h{cout > 0 ? ` · ${formatCAD(totalHeures * cout)}` : ""}
                  </span>
                </li>
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ListChecks className="h-4 w-4" /> Tâches assignées
            </CardTitle>
          </CardHeader>
          <CardContent>
            {tasks.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Aucune tâche assignée.</p>
            ) : (
              <ul className="divide-y">
                {tasks.map((t, i) => (
                  <li key={i} className="py-2 text-sm">
                    <p className="font-medium">{t.nom}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.projectId ? (
                        <Link href={`/projets/${t.projectId}`} className="hover:underline">
                          {t.projectName}
                        </Link>
                      ) : (
                        t.projectName ?? "—"
                      )}{" "}
                      · {formatDateShort(t.debut)} → {formatDateShort(t.fin)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Poinçons récents</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {entries.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Aucun poinçon.</p>
          ) : (
            <ul className="divide-y">
              {entries.slice(0, 15).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div className="flex items-center gap-2">
                    {e.clockInPhoto && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`/api/timeclock/photo/${e.clockInPhoto}`}
                        alt=""
                        className="h-8 w-8 rounded object-cover"
                      />
                    )}
                    <div>
                      <p>{e.project?.name ?? "Sans chantier"}</p>
                      <p className="text-xs text-muted-foreground">{formatDateTime(e.clockIn)}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-medium tabular-nums">
                      {e.heuresTravaillees ? Number(e.heuresTravaillees).toFixed(2) : "—"} h
                    </span>
                    {e.approved && <Badge variant="success" className="ml-2">Approuvé</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function InfoCard({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          {icon}
          {label}
        </div>
        <p className="text-sm font-medium">{children}</p>
      </CardContent>
    </Card>
  );
}
