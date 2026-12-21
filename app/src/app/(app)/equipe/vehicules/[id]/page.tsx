import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Wrench } from "lucide-react";
import type { VehicleMaintenanceType } from "@prisma/client";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { formatCAD, formatDateTime } from "@/lib/utils";
import { entretienVisible, estResponsableFlotte, ficheVisible, voitCouts, voitTraceur } from "@/lib/flotte/acces";
import { echeancesFlotte, employesActifs } from "@/lib/flotte/donnees";
import { equipementDuVehicule } from "@/lib/flotte/equipement";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { intervallesDuVehicule } from "@/lib/flotte/entretien-du";
import { CLE_INTERVALLE_HEURES } from "@/lib/flotte/releve-compteur";
import { TYPES_ENTRETIEN, dateCourte, nomVehicule } from "@/lib/flotte/libelles";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HistoriqueVerifications } from "@/components/flotte/historique-verifications";
import { FicheTechnique } from "@/app/(app)/m/camion/fiche";
import { EquipementListe } from "@/app/(app)/m/camion/equipement";
import { Carnet, type EntreeCarnet, type Raccourci } from "@/app/(app)/m/camion/carnet";
import { VehicleForm } from "../vehicule-form";
import { versInitial } from "../initial";
import { STATUT_LABEL } from "../labels";
import { CarteMachine } from "./machine";
import { CarteReparation } from "./bons";
import { lireEtatMachine } from "@/lib/flotte/machine-etat";

export const dynamic = "force-dynamic";

const jourDe = (d: Date) => d.toISOString().slice(0, 10);

/** Fiche bureau d'un véhicule : fiche technique, entretiens dus, carnet d'entretien, équipement, vérifications. */
export default async function FicheVehiculeBureau({ params }: { params: { id: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const { db, orgId } = await prismaOrg();
  const brut = await db.vehicle.findUnique({ where: { id: params.id } });
  if (!brut) notFound();
  const finances = voitCouts(user.role);
  // Machine (L9-04) : type EQUIPEMENT, ou tout véhicule qui a déjà un compteur d'heures.
  const machine = brut.type === "EQUIPEMENT" || brut.heuresMoteur != null;
  const [releves, typesEquipement] = machine
    ? await Promise.all([
        db.releveCompteur.findMany({ where: { vehicleId: brut.id }, orderBy: { date: "desc" }, take: 15, select: { id: true, date: true, heures: true, km: true, source: true, note: true } }),
        db.equipmentType.findMany({ where: { actif: true, petitOutil: false }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
      ])
    : ([[], []] as [never[], never[]]);
  const [reglages, entretiensBruts, echeances, conducteurs, vendors, expenses, bills] = await Promise.all([
    lireReglagesFlotte(orgId),
    db.vehicleMaintenance.findMany({ where: { vehicleId: brut.id }, orderBy: { date: "desc" }, take: 200 }),
    echeancesFlotte({ vehicleIds: [brut.id] }),
    employesActifs(),
    db.vendor.findMany({ where: { actif: true }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
    finances ? db.expense.findMany({ where: { vehicleId: brut.id }, orderBy: { date: "desc" }, take: 100, select: { id: true, numero: true, date: true, montant: true } }) : Promise.resolve([]),
    finances ? db.bill.findMany({ where: { vehicleId: brut.id }, orderBy: { date: "desc" }, take: 100, select: { id: true, numero: true, date: true, sousTotal: true } }) : Promise.resolve([]),
  ]);
  const v = ficheVisible(brut, user.role);
  // QR, inspection avant usage et bons de travail (L9-05) : machines, ou tout véhicule qui a un QR ou un bon ouvert.
  const etatMachine = machine || brut.enReparation || brut.jetonQr ? await lireEtatMachine(brut.id) : null;
  const conducteur = brut.conducteurHabituelId ? conducteurs.find((c) => c.id === brut.conducteurHabituelId)?.nom ?? null : null;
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
        heuresMoteur: e.heuresMoteur != null ? Number(e.heuresMoteur) : null,
        creeParId: e.creeParId,
        creePar: e.creeParId ? auteurs.get(e.creeParId) ?? null : null,
        cout: e.cout != null ? Number(e.cout) : null,
        expenseId: e.expenseId,
        billId: e.billId,
      },
      user.role,
    ),
  );
  const intervalles = intervallesDuVehicule(reglages.intervalles, brut.intervallesEntretien);
  const raccourcis: Raccourci[] = Object.values(intervalles)
    .filter((iv) => (TYPES_ENTRETIEN as string[]).includes(iv.type))
    .map((iv) => ({ libelle: iv.libelle, type: iv.type as VehicleMaintenanceType }));
  const ech = echeances.get(brut.id);
  const coutTotal = finances ? entretiensBruts.reduce((s, e) => s + (e.cout != null ? Number(e.cout) : 0), 0) : 0;

  return (
    <div>
      <Link href="/equipe/vehicules" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Flotte
      </Link>
      <PageHeader title={nomVehicule(brut)} description={[brut.marque, brut.modele, brut.annee].filter(Boolean).join(" ") || undefined}>
        <Badge variant={brut.statut === "ACTIF" ? "success" : "muted"}>{STATUT_LABEL[brut.statut]}</Badge>
        {brut.enReparation && <Badge variant="destructive">En réparation</Badge>}
        {finances && (
          <Link href={`/comptabilite/vehicules/${brut.id}`} className="text-sm text-primary hover:underline">Coûts</Link>
        )}
        <VehicleForm vendors={vendors} conducteurs={conducteurs} peutTraceur={voitTraceur(user.role)} vehicle={versInitial(brut, user.role)} />
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="h-4 w-4" /> Entretiens dus</CardTitle></CardHeader>
            <CardContent>
              {!ech || (ech.dues.length === 0 && ech.bientot.length === 0) ? (
                <p className="text-sm text-muted-foreground">Rien de dû ni d&apos;imminent.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {ech.dues.map((d) => <li key={d.cle}><span className="font-medium text-destructive">{d.libelle}</span> : {d.raison}</li>)}
                  {ech.bientot.map((d) => <li key={d.cle}><span className="font-medium text-warning">Bientôt : {d.libelle}</span> ({d.raison})</li>)}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Carnet d&apos;entretien</CardTitle>
              {finances && coutTotal > 0 && <p className="text-sm text-muted-foreground">Coûts inscrits au carnet : {formatCAD(coutTotal)}</p>}
            </CardHeader>
            <CardContent>
              <Carnet
                vehicleId={brut.id}
                entrees={entrees}
                odometre={brut.odometre}
                heures={machine ? (brut.heuresMoteur != null ? Number(brut.heuresMoteur) : null) : undefined}
                userId={user.id}
                responsable={estResponsableFlotte(user.role)}
                voitCouts={finances}
                raccourcis={raccourcis}
                garageParDefaut={brut.garageNom}
                liens={finances ? {
                  expenses: expenses.map((x) => ({ id: x.id, libelle: `${x.numero} · ${dateCourte(x.date)} · ${formatCAD(Number(x.montant))}` })),
                  bills: bills.map((x) => ({ id: x.id, libelle: `${x.numero} · ${dateCourte(x.date)} · ${formatCAD(Number(x.sousTotal))}` })),
                } : undefined}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Vérifications hebdomadaires</CardTitle></CardHeader>
            <CardContent>
              <HistoriqueVerifications vehicleId={brut.id} />
            </CardContent>
          </Card>
          {/* Étape c : accidents du véhicule (à ajouter ici). */}
        </div>

        <div className="space-y-6">
          {etatMachine && (
            <Card>
              <CardHeader><CardTitle>Réparation et inspections</CardTitle></CardHeader>
              <CardContent>
                <CarteReparation
                  vehicleId={brut.id}
                  enReparation={etatMachine.enReparation}
                  bons={etatMachine.bonsOuverts.map((b) => ({ id: b.id, quand: formatDateTime(b.le), description: b.description, par: b.par }))}
                  inspections={etatMachine.inspections.map((i) => ({ id: i.id, quand: formatDateTime(i.le), par: i.par, problemes: i.echecs.map((e) => e.libelle) }))}
                  aUnQr={!!etatMachine.lienQr}
                />
              </CardContent>
            </Card>
          )}
          {machine && (
            <Card>
              <CardHeader><CardTitle>Heures moteur</CardTitle></CardHeader>
              <CardContent>
                <CarteMachine
                  vehicleId={brut.id}
                  heures={brut.heuresMoteur != null ? Number(brut.heuresMoteur) : null}
                  heuresLe={brut.heuresMoteurLe ? formatDateTime(brut.heuresMoteurLe) : null}
                  releves={releves.map((r) => ({ id: r.id, quand: formatDateTime(r.date), heures: r.heures != null ? Number(r.heures) : null, km: r.km, source: r.source, note: r.note }))}
                  typesEquipement={typesEquipement}
                  equipmentTypeId={brut.equipmentTypeId}
                  intervalleHeures={intervalles[CLE_INTERVALLE_HEURES]?.heures ?? null}
                  admin={user.role === "SUPERADMIN" || user.role === "ADMIN"}
                />
              </CardContent>
            </Card>
          )}
          <FicheTechnique v={v} conducteur={conducteur} />
          <Card>
            <CardHeader><CardTitle>Équipement standard</CardTitle></CardHeader>
            <CardContent>
              <EquipementListe vehicleId={brut.id} elements={equipementDuVehicule(brut.equipement, reglages.gabaritEquipement)} bureau />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
