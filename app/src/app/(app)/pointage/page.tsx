import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireUser, isOfficeOrAbove } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { PunchWidget, type PunchProject, type ActivePunch } from "@/components/timeclock/punch-widget";
import { choisirChantierInitial } from "@/components/timeclock/pointage-client";
import { programmeDuJour, type DestinataireProgramme } from "@/lib/projects/programme";
import { jourQuebec } from "@/lib/projects/calendrier";

export default async function PointagePage() {
  const { db } = await prismaOrg();
  const user = await requireUser();
  const canManage = isOfficeOrAbove(user.role);

  const emp = await db.resource.findFirst({
    where: { userId: user.id, type: "EMPLOYE" },
  });

  let active: ActivePunch | null = null;
  if (emp) {
    const entry = await db.timeClockEntry.findFirst({
      where: { resourceId: emp.id, clockOut: null },
      include: { project: true, breaks: { where: { fin: null } } },
    });
    if (entry) {
      active = {
        id: entry.id,
        clockIn: entry.clockIn.toISOString(),
        projectName: entry.project?.name ?? null,
        onBreak: entry.breaks.length > 0,
      };
    }
  }

  const projectsRaw = await db.project.findMany({
    where: { status: { in: ["PLANIFIE", "EN_COURS", "EN_PAUSE"] } },
    orderBy: { name: "asc" },
    include: { scheduleTasks: { orderBy: { ordre: "asc" }, select: { id: true, nom: true } } },
  });
  const projects: PunchProject[] = projectsRaw.map((p) => ({
    id: p.id,
    name: p.name,
    tasks: p.scheduleTasks.map((t) => ({ id: t.id, nom: t.nom })),
  }));

  // L2B-34 : chantier présélectionné = programme du jour de la personne, sinon dernier chantier pointé, sinon à choisir.
  let chantierInitial = "";
  if (!active) {
    const [programme, dernier] = await Promise.all([
      programmeDuJour(jourQuebec(new Date())).catch((): DestinataireProgramme[] => []),
      emp
        ? db.timeClockEntry.findFirst({
            where: { resourceId: emp.id, projectId: { not: null } },
            orderBy: { clockIn: "desc" },
            select: { projectId: true },
          })
        : null,
    ]);
    const duJour = programme.find((d) => d.type === "EMPLOYE" && d.userId === user.id)?.chantiers[0]?.projectId ?? null;
    chantierInitial = choisirChantierInitial(projects, { duJour, dernier: dernier?.projectId ?? null });
  }

  return (
    <div>
      <PageHeader title="Pointage" description="Poinçonnez votre entrée et votre sortie">
        {canManage && (
          <Link href="/equipe">
            <Button variant="outline">
              <ClipboardList className="h-4 w-4" /> Gestion
            </Button>
          </Link>
        )}
      </PageHeader>
      <PunchWidget active={active} projects={projects} chantierInitial={chantierInitial} />
    </div>
  );
}
