import Link from "next/link";
import { cookies } from "next/headers";
import { Truck, Wrench } from "lucide-react";
import type { VehicleMaintenanceType } from "@prisma/client";
import { requireUser } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { cn } from "@/lib/utils";
import { entretienVisible, estResponsableFlotte, ficheVisible, voitCouts } from "@/lib/flotte/acces";
import { echeancesFlotte, ressourceDe } from "@/lib/flotte/donnees";
import { equipementDuVehicule, problemesEquipement } from "@/lib/flotte/equipement";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { TYPES_ENTRETIEN, nomVehicule } from "@/lib/flotte/libelles";
import { FicheTechnique } from "./fiche";
import { EquipementListe } from "./equipement";
import { Carnet, type EntreeCarnet, type Raccourci } from "./carnet";
import { MemoriserCamion } from "./memoriser";
// Étape b : vérification hebdomadaire (composant fourni par verification.tsx).
import { VerificationHebdo } from "./verification";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mon camion" };

const ONGLETS = [
  { cle: "verification", libelle: "Vérification" },
  { cle: "equipement", libelle: "Équipement" },
  { cle: "entretien", libelle: "Entretien" },
  { cle: "fiche", libelle: "Fiche" },
] as const;
type Onglet = (typeof ONGLETS)[number]["cle"];

const jourDe = (d: Date) => d.toISOString().slice(0, 10);

/**
 * « Mon camion » (téléphone d'abord) : choix du camion (conducteur habituel, sinon le dernier choisi, sinon la liste),
 * puis Vérification (étape b), Équipement, Entretien et Fiche (lecture seule, jamais de prix ni de traceur pour un employé).
 */
export default async function MonCamion({ searchParams }: { searchParams?: { v?: string; o?: string; choisir?: string } }) {
  const user = await requireUser();
  const { db, orgId } = await prismaOrg();
  const camions = await db.vehicle.findMany({
    where: { statut: "ACTIF", actif: true },
    orderBy: [{ numeroUnite: "asc" }, { nom: "asc" }],
    select: { id: true, nom: true, numeroUnite: true, plaque: true, conducteurHabituelId: true },
  });
  const maRessource = await ressourceDe(user.id);
  const memorise = cookies().get("flotte_camion")?.value;
  const demande = searchParams?.v && camions.some((c) => c.id === searchParams.v) ? searchParams.v : null;
  const choisiId = searchParams?.choisir
    ? null
    : demande ?? (maRessource ? camions.find((c) => c.conducteurHabituelId === maRessource)?.id : undefined) ?? (memorise && camions.some((c) => c.id === memorise) ? memorise : null);

  if (!choisiId) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
        <h1 className="text-xl font-semibold">Mon camion</h1>
        {camions.length === 0 ? (
          <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun camion actif pour l&apos;instant.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Choisis le camion que tu conduis.</p>
            <ul className="space-y-2">
              {camions.map((c) => (
                <li key={c.id}>
                  <Link href={`/m/camion?v=${c.id}`} className="flex min-h-14 items-center gap-3 rounded-lg border bg-card px-4 text-base font-medium hover:bg-muted">
                    <Truck className="h-5 w-5 shrink-0 text-primary" />
                    <span>{nomVehicule(c)}</span>
                    {c.plaque && <span className="ml-auto text-sm text-muted-foreground">{c.plaque}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }

  const onglet: Onglet = ONGLETS.some((o) => o.cle === searchParams?.o) ? (searchParams!.o as Onglet) : "verification";
  const [brut, reglages, entretiensBruts, echeances] = await Promise.all([
    db.vehicle.findUniqueOrThrow({ where: { id: choisiId } }),
    lireReglagesFlotte(orgId),
    db.vehicleMaintenance.findMany({ where: { vehicleId: choisiId }, orderBy: { date: "desc" }, take: 50 }),
    echeancesFlotte({ vehicleIds: [choisiId] }),
  ]);
  const v = ficheVisible(brut, user.role);
  const conducteur = brut.conducteurHabituelId
    ? (await db.resource.findUnique({ where: { id: brut.conducteurHabituelId }, select: { nom: true } }))?.nom ?? null
    : null;
  const equipement = equipementDuVehicule(brut.equipement, reglages.gabaritEquipement);
  const auteurs = new Map(
    (await db.user.findMany({ where: { id: { in: [...new Set(entretiensBruts.map((e) => e.creeParId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );
  const entrees: EntreeCarnet[] = entretiensBruts.map((e) =>
    entretienVisible(
      {
        id: e.id,
        date: jourDe(e.date),
        type: e.type,
        odometre: e.odometre,
        description: e.description,
        garageNom: e.garageNom,
        documentIds: e.documentIds,
        prochainKm: e.prochainKm,
        prochaineDate: e.prochaineDate ? jourDe(e.prochaineDate) : null,
        creeParId: e.creeParId,
        creePar: e.creeParId ? auteurs.get(e.creeParId) ?? null : null,
        cout: e.cout != null ? Number(e.cout) : null,
        expenseId: e.expenseId,
        billId: e.billId,
      },
      user.role,
    ),
  );
  const raccourcis: Raccourci[] = Object.values(reglages.intervalles)
    .filter((iv) => (TYPES_ENTRETIEN as string[]).includes(iv.type))
    .map((iv) => ({ libelle: iv.libelle, type: iv.type as VehicleMaintenanceType }));
  const ech = echeances.get(choisiId);
  const pb = problemesEquipement(equipement);

  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <MemoriserCamion vehicleId={choisiId} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold leading-tight">{nomVehicule(brut)}</h1>
          <p className="text-sm text-muted-foreground">
            {[brut.plaque, brut.odometre != null ? `${brut.odometre.toLocaleString("fr-CA")} km` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        {camions.length > 1 && (
          <Link href="/m/camion?choisir=1" className="flex min-h-12 shrink-0 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">Changer</Link>
        )}
      </div>

      {ech && ech.dues.length > 0 && (
        <div className="rounded-lg border border-warning-bord bg-warning-doux p-3 text-sm text-warning">
          <p className="flex items-center gap-2 font-medium"><Wrench className="h-4 w-4" /> Entretien dû</p>
          <ul className="mt-1 list-disc pl-5">{ech.dues.map((d) => <li key={d.cle}>{d.libelle} : {d.raison}</li>)}</ul>
        </div>
      )}

      <nav className="grid grid-cols-4 gap-1 rounded-lg border bg-card p-1" aria-label="Sections du camion">
        {ONGLETS.map((o) => (
          <Link
            key={o.cle}
            href={`/m/camion?v=${choisiId}&o=${o.cle}`}
            className={cn("flex min-h-12 items-center justify-center rounded-md px-1 text-center text-sm font-medium", onglet === o.cle ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            aria-current={onglet === o.cle ? "page" : undefined}
          >
            {o.libelle}
            {o.cle === "equipement" && pb > 0 && <span className="ml-1 rounded-full bg-warning px-1.5 text-xs text-warning-foreground">{pb}</span>}
          </Link>
        ))}
      </nav>

      {onglet === "verification" && (
        <section data-emplacement="verification-hebdo">
          {/* ÉTAPE b : composant de la vérification hebdomadaire. */}
          <VerificationHebdo vehicleId={choisiId} />
        </section>
      )}

      {onglet === "equipement" && <EquipementListe vehicleId={choisiId} elements={equipement} />}

      {onglet === "entretien" && (
        <Carnet
          vehicleId={choisiId}
          entrees={entrees}
          odometre={brut.odometre}
          userId={user.id}
          responsable={estResponsableFlotte(user.role)}
          voitCouts={voitCouts(user.role)}
          raccourcis={raccourcis}
          garageParDefaut={brut.garageNom}
        />
      )}

      {onglet === "fiche" && <FicheTechnique v={v} conducteur={conducteur} />}
    </div>
  );
}
