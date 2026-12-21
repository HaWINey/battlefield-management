import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { dateLisible } from "@/lib/sst/lecture";
import { OuvrirEnquete } from "./ouvrir";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nouvelle enquête" };

/** Nouvelle enquête : ?registreId= (entrée du registre) ou ?accidentId= (accident de véhicule). */
export default async function PageNouvelleEnquete({ searchParams }: { searchParams: { registreId?: string; accidentId?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const registreId = searchParams.registreId || null;
  const accidentId = searchParams.accidentId || null;
  const entree = registreId ? await db.registreSst.findUnique({ where: { id: registreId }, select: { id: true, numero: true, date: true, travailleurNom: true } }) : null;
  const accident = accidentId ? await db.vehicleAccident.findUnique({ where: { id: accidentId }, select: { id: true, date: true, lieu: true } }) : null;
  if (!entree && !accident) notFound();
  const sujet = entree
    ? `Registre n° ${entree.numero}, ${entree.travailleurNom}, ${dateLisible(entree.date)}`
    : `Accident de véhicule${accident?.date ? ` du ${dateLisible(accident.date)}` : ""}${accident?.lieu ? `, ${accident.lieu}` : ""}`;
  return (
    <div className="space-y-6">
      <PageHeader title="Nouvelle enquête" description={sujet}>
        <Button asChild variant="outline"><Link href="/sante-securite/enquetes">Enquêtes</Link></Button>
      </PageHeader>
      <p className="max-w-2xl text-sm text-muted-foreground">
        L'enquête note les faits, les causes et les correctifs. Chaque correctif devient une tâche assignée avec son échéance. Rien ne se supprime.
      </p>
      <OuvrirEnquete registreId={entree?.id ?? null} accidentId={accident?.id ?? null} />
    </div>
  );
}
