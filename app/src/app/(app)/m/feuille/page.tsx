import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronRight, ClipboardList } from "lucide-react";
import { requireUser } from "@/lib/session";
import { AccesRefuse } from "@/lib/securite/permissions";
import { jourQuebec, plusJours } from "@/lib/projects/calendrier";
import { jourValide } from "@/lib/terrain/feuille-equipe";
import { chantiersDuJour, lireFeuille } from "@/lib/terrain/feuille-equipe-serveur";
import { FeuilleEquipe } from "@/components/terrain/feuille-equipe";

export const dynamic = "force-dynamic";
export const metadata = { title: "Feuille d'équipe" };

const ROLES = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"];
const STATUT: Record<string, string> = { BROUILLON: "brouillon", SOUMISE: "envoyée au bureau", APPROUVEE: "approuvée" };
const dateLongue = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/**
 * Feuille de temps d'équipe (L9-07, vague 21), téléphone d'abord : sans `p`, les chantiers du jour où la personne peut
 * remplir une feuille (terrain : ses affectations du jour) ; avec `p`, la feuille du chantier. `d` = jour (défaut :
 * aujourd'hui, heure de Québec). Aucun prix ni taux en dollars.
 */
export default async function PageFeuilleEquipe({ searchParams }: { searchParams?: { p?: string; d?: string } }) {
  const user = await requireUser();
  if (!ROLES.includes(user.role)) notFound();
  const aujourdhui = jourQuebec(new Date());
  const jour = jourValide(searchParams?.d) ? searchParams!.d! : aujourdhui;
  const lien = (j: string, p?: string) => `/m/feuille?d=${j}${p ? `&p=${encodeURIComponent(p)}` : ""}`;

  if (searchParams?.p) {
    let vue: Awaited<ReturnType<typeof lireFeuille>>;
    try {
      vue = await lireFeuille(user, searchParams.p, jour);
    } catch (e) {
      if (e instanceof AccesRefuse) notFound();
      throw e;
    }
    return (
      <div className="mx-auto w-full max-w-xl space-y-5 pb-24">
        <div className="flex items-center gap-2">
          <Link href={lien(jour)} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full hover:bg-muted" aria-label="Retour aux chantiers du jour">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold leading-tight">{vue.projet.nom}</h1>
            <p className="truncate text-sm text-muted-foreground">Feuille d&apos;équipe du {dateLongue(jour)}</p>
          </div>
        </div>
        <FeuilleEquipe key={`${vue.projet.id}-${jour}-${vue.feuille?.id ?? "nouvelle"}`} vue={vue} />
      </div>
    );
  }

  const chantiers = await chantiersDuJour(user, jour);
  const nav = "inline-flex min-h-12 items-center rounded-md border bg-card px-3 text-sm hover:bg-muted";
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 pb-24">
      <h1 className="text-xl font-semibold">Feuille d&apos;équipe</h1>
      <p className="text-sm text-muted-foreground">Heures de chaque membre et quantités posées, pour un chantier et un jour. Le pointage reste celui de la paie.</p>
      <div className="flex flex-wrap gap-2">
        <Link href={lien(plusJours(jour, -1))} className={nav}>Veille</Link>
        <Link href={lien(aujourdhui)} className={nav}>Aujourd&apos;hui</Link>
        {jour < aujourdhui && <Link href={lien(plusJours(jour, 1))} className={nav}>Lendemain</Link>}
      </div>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{jour === aujourdhui ? "Aujourd'hui" : ""} {dateLongue(jour)}</h2>
      {chantiers.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun chantier où tu es affecté ce jour-là.</p>
      ) : (
        <ul className="space-y-3">
          {chantiers.map((c) => (
            <li key={c.projectId}>
              <Link href={lien(jour, c.projectId)} className="flex min-h-16 items-center gap-3 rounded-lg border bg-card p-4 hover:bg-muted">
                <ClipboardList className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold">{c.nom}</span>
                  <span className="block truncate text-sm text-muted-foreground">{c.statut ? `Feuille ${STATUT[c.statut] ?? c.statut}` : "Feuille à remplir"}{c.adresse ? ` · ${c.adresse}` : ""}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
