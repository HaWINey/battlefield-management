import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser, isOfficeOrAbove } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { jourDemande, lireTableauJour } from "@/lib/planification/jour";
import { jourQuebec, plusJours } from "@/lib/projects/calendrier";
import { resumesFeuillesJour } from "@/lib/terrain/feuille-equipe-serveur";
import { TableauJourClient } from "./tableau-jour-client";

/**
 * Tableau du jour (L9-06, vague 19, sans migration) : chantiers × employés, machines et camions d'un jour, disponibles,
 * conflits, aperçu de l'horaire par employé, heures pointées. Bureau seulement. Pont MCP : planification.jour (gantt.ts).
 * Vague 21 (L9-07) : état de la feuille d'équipe de chaque chantier + bouton « Feuille d'équipe » (/m/feuille).
 */
export default async function TableauJourPage({ searchParams }: { searchParams?: { d?: string } }) {
  const user = await requireUser();
  if (!isOfficeOrAbove(user.role)) redirect("/planification");
  const jour = jourDemande(searchParams?.d);
  const [tableau, feuilles] = await Promise.all([lireTableauJour(jour), resumesFeuillesJour(jour)]);
  const aujourdhui = jourQuebec(new Date());
  const libelle = new Date(`${jour}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const lien = (j: string) => `/planification/jour?d=${j}`;
  const nav = "inline-flex min-h-10 items-center gap-1 rounded-md border bg-card px-3 text-sm hover:bg-muted";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tableau du jour"
        description={`${libelle}${jour === plusJours(aujourdhui, 1) ? " (demain)" : jour === aujourdhui ? " (aujourd'hui)" : ""} : qui va où, avec quelles machines et quels camions`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Link href={lien(plusJours(jour, -1))} className={nav}><ChevronLeft className="h-4 w-4" />Veille</Link>
        <Link href={lien(aujourdhui)} className={nav}>Aujourd&apos;hui</Link>
        <Link href={lien(plusJours(aujourdhui, 1))} className={nav}>Demain</Link>
        <Link href={lien(plusJours(jour, 1))} className={nav}>Lendemain<ChevronRight className="h-4 w-4" /></Link>
        <form action="/planification/jour" className="flex items-center gap-2">
          <input type="date" name="d" defaultValue={jour} aria-label="Choisir le jour" className="h-10 rounded-md border border-input bg-background px-2 text-sm" />
          <button type="submit" className={nav}>Voir</button>
        </form>
        <Link href="/planification?onglet=charge" className="ml-auto text-sm text-muted-foreground underline-offset-4 hover:underline">Charge de l&apos;équipe (14 jours)</Link>
      </div>
      <TableauJourClient tableau={tableau} feuilles={feuilles} />
    </div>
  );
}
