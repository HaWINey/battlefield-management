import Link from "next/link";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Kiosk } from "@/components/timeclock/kiosk";
import type { PunchProject } from "@/components/timeclock/punch-widget";

export default async function KiosquePage() {
  const { db } = await prismaOrg();
  const user = await requireRole("ADMIN", "OFFICE");

  const [employees, projectsRaw] = await Promise.all([
    db.resource.findMany({
      where: { type: "EMPLOYE", actif: true, pinHash: { not: null } },
      orderBy: { nom: "asc" },
      select: { id: true, nom: true },
    }),
    db.project.findMany({
      where: { status: { in: ["PLANIFIE", "EN_COURS", "EN_PAUSE"] } },
      orderBy: { name: "asc" },
      include: { scheduleTasks: { orderBy: { ordre: "asc" }, select: { id: true, nom: true } } },
    }),
  ]);

  const projects: PunchProject[] = projectsRaw.map((p) => ({
    id: p.id,
    name: p.name,
    tasks: p.scheduleTasks.map((t) => ({ id: t.id, nom: t.nom })),
  }));

  return (
    <div>
      <PageHeader title="Kiosque de pointage" description="Sélectionnez votre nom et entrez votre NIP" />
      {/* L5-08 : la tablette dédiée (/borne) pointe sans laisser un compte du bureau ouvert. */}
      {(user.role === "ADMIN" || user.role === "SUPERADMIN") && (
        <p className="mb-4 rounded-md border bg-muted/40 p-3 text-sm">
          Tablette laissée sur le chantier ? <Link href="/equipe/kiosques" className="font-medium underline">Passer à un appareil dédié</Link> : elle pointe par NIP sans session du bureau ouverte.
        </p>
      )}
      <Kiosk employees={employees} projects={projects} />
    </div>
  );
}
