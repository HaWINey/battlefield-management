import type { Viewport } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import localFont from "next/font/local";
import { requireUser } from "@/lib/session";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { prismaOrg } from "@/lib/organisation/db";
import { conceptionDeProjet } from "@/lib/configurateur-3d/serveur/conception-projet";
import { marquePageConfigurateur } from "@/lib/configurateur-3d/serveur/marque-page";
import { VisionneuseConfigurateur } from "@/components/configurateur/visionneuse";

const montserrat = localFont({ src: "../../../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

export const dynamic = "force-dynamic";
export const metadata = { title: "Conception 3D" };

/** iPhone : plein écran jusqu'aux bords, pas de zoom de page (les gestes vont à la 3D). */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover" };

/**
 * I2 — la conception 3D de référence (signée) d'un projet, pour l'équipe sur le chantier : 3D en lecture seule, plan coté,
 * armoires qui s'ouvrent, spécifications par spécialité, liste des caissons et mesure entre deux points. Plein écran,
 * gros boutons (iPhone). Rôles qui lisent les projets (FIELD compris), projet visible seulement (chargé de projet : les
 * siens). Jamais l'éditeur, jamais de prix.
 */
export default async function PageConceptionTerrain({ params, searchParams }: { params: { projectId: string }; searchParams?: { retour?: string } }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets")) notFound();
  const { db } = await prismaOrg();
  const projet = await db.project.findFirst({ where: { id: params.projectId, ...filtreProjetsVisibles(user) }, select: { id: true, name: true } });
  if (!projet) notFound();
  const [c, { marque, operatrice }] = await Promise.all([conceptionDeProjet(projet.id, { pour: "terrain" }), marquePageConfigurateur()]);
  const retour = searchParams?.retour === "projet" ? `/projets/${projet.id}` : "/m/jour";
  if (!c) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-4 py-6">
        <h1 className="text-lg font-semibold">{projet.name}</h1>
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Ce projet n&apos;a pas de conception 3D signée.</p>
        <Link href={retour} className="flex min-h-12 items-center justify-center rounded-md border text-base font-medium hover:bg-muted">Retour</Link>
      </div>
    );
  }
  const le = new Date(c.signeeLe).toLocaleDateString("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" });
  return (
    <div className={`fixed inset-0 z-[60] ${operatrice ? montserrat.variable : ""}`} data-conception-terrain>
      <VisionneuseConfigurateur
        scene={{ ...c.scene, client: { ...c.scene.client, titre: projet.name, sousTitre: c.libelle } }}
        catalogue={c.catalogue} choix={c.choix} marque={marque} recap={c.recap} titreRecap="Choix du client"
        mention={`Version ${c.version}, signée le ${le}${c.source ? ` (${c.source})` : ""}.`}
        terrain={{ sections: c.sections ?? [], caissons: c.caissons ?? [], retour: { href: retour, libelle: "Retour" } }}
      />
    </div>
  );
}
