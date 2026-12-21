import { notFound } from "next/navigation";
import { Wrench } from "lucide-react";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { formatDateTime } from "@/lib/utils";
import { nomVehicule } from "@/lib/flotte/libelles";
import { trouverMachineParJeton } from "@/lib/flotte/inspection-avant-usage";
import { lireEtatMachine } from "@/lib/flotte/machine-etat";
import { PanneauMachine } from "./panneau";

export const dynamic = "force-dynamic";
export const metadata = { title: "Machine" };

/**
 * Page du QR collé sur une machine (L9-05). CONNECTÉE : sans session, le middleware renvoie à la connexion puis ici.
 * Le jeton ne sert qu'à trouver la machine dans l'organisation de la session ; jeton mal formé, inconnu ou d'une autre
 * organisation = le même 404. Aucune donnée de client (ni chantier, ni prix).
 */
export default async function MachineQr({ params }: { params: { jeton: string } }) {
  await requireRole("ADMIN", "OFFICE", "FIELD");
  const { db, orgId } = await prismaOrg();
  const v = await trouverMachineParJeton(orgId, params.jeton, (where) =>
    db.vehicle.findFirst({ where, select: { id: true, nom: true, numeroUnite: true, statut: true, actif: true } }),
  );
  if (!v) notFound();
  const etat = await lireEtatMachine(v.id);
  if (!etat) notFound();
  const active = v.statut === "ACTIF" && v.actif;

  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div>
        <h1 className="text-xl font-semibold leading-tight">{nomVehicule(v)}</h1>
        <p className="text-sm text-muted-foreground">
          {etat.heuresMoteur != null ? `${etat.heuresMoteur.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} h au compteur` : "Heures au compteur non inscrites"}
        </p>
      </div>

      {!active && <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Cette machine n&apos;est pas active (vendue ou hors service).</p>}

      {etat.enReparation && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
          <p className="flex items-center gap-2 font-semibold"><Wrench className="h-4 w-4" /> En réparation : ne pas utiliser</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {etat.bonsOuverts.map((b) => (
              <li key={b.id} className="whitespace-pre-line">{formatDateTime(b.le)} : {b.description ?? "Bon de travail ouvert"}</li>
            ))}
          </ul>
        </div>
      )}

      {active && (
        <PanneauMachine
          vehicleId={v.id}
          points={etat.pointsAvantUsage}
          derniereInspection={etat.inspections[0] ? { le: formatDateTime(etat.inspections[0].le), par: etat.inspections[0].par, probleme: etat.inspections[0].problemeSignale } : null}
        />
      )}
    </div>
  );
}
