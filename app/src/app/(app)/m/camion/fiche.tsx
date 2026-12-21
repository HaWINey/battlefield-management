import type { ReactNode } from "react";
import { TYPE_LABEL } from "@/app/(app)/equipe/vehicules/labels";
import type { Vehicle } from "@prisma/client";

/**
 * Fiche technique en LECTURE (téléphone et bureau). Reçoit une fiche déjà passée par ficheVisible() : ce qui en a été
 * retiré (prix, traceur) n'est jamais affiché. Aucun prix ni coût ici.
 */
type FicheV = Partial<Vehicle> & { nom: string; type: Vehicle["type"] };

function Ligne({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === "") return null;
  return (
    <div className="flex justify-between gap-3 border-b py-2 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

const nb = (n: number | null | undefined, unite: string) => (n == null ? null : `${n.toLocaleString("fr-CA")} ${unite}`);
const tel = (t: string | null | undefined) => (t ? <a href={`tel:${t.replace(/[^\d+]/g, "")}`} className="text-primary underline">{t}</a> : null);

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-4">
      <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{titre}</h3>
      {children}
    </section>
  );
}

export function FicheTechnique({ v, conducteur }: { v: FicheV; conducteur?: string | null }) {
  return (
    <div className="space-y-3">
      <Bloc titre="Identification">
        <Ligne label="Unité">{v.numeroUnite}</Ligne>
        <Ligne label="Type">{TYPE_LABEL[v.type]}</Ligne>
        <Ligne label="Véhicule">{[v.marque, v.modele, v.annee].filter(Boolean).join(" ")}</Ligne>
        <Ligne label="Plaque">{v.plaque}</Ligne>
        <Ligne label="NIV (VIN)">{v.vin}</Ligne>
        <Ligne label="Odomètre">{nb(v.odometre, "km")}</Ligne>
        <Ligne label="Conducteur habituel">{conducteur}</Ligne>
      </Bloc>
      <Bloc titre="Moteur et remorquage">
        <Ligne label="Moteur">{v.moteur}</Ligne>
        <Ligne label="Transmission">{v.transmission}</Ligne>
        <Ligne label="Rouage">{v.rouage}</Ligne>
        <Ligne label="Rapport de pont">{v.rapportPont}</Ligne>
        <Ligne label="Remorquage max.">{nb(v.capaciteRemorquageLb, "lb")}</Ligne>
        <Ligne label="Charge utile">{nb(v.chargeUtileLb, "lb")}</Ligne>
        <Ligne label="Poids max. sur la boule">{nb(v.poidsBouleMaxLb, "lb")}</Ligne>
        <Ligne label="Hauteur hors tout">{nb(v.hauteurHorsToutMm, "mm")}</Ligne>
      </Bloc>
      <Bloc titre="Pneus et liquides">
        <Ligne label="Pneus">{v.pneusDimension}</Ligne>
        <Ligne label="Pression">{nb(v.pneusPressionPsi, "psi")}</Ligne>
        <Ligne label="Couple des écrous">{nb(v.coupleEcrousLbPi, "lb-pi")}</Ligne>
        <Ligne label="Huile">{[v.huileType, v.huileQuantiteL != null ? `${Number(v.huileQuantiteL).toLocaleString("fr-CA")} L` : null].filter(Boolean).join(" · ")}</Ligne>
        <Ligne label="Filtre à huile">{v.filtreHuile}</Ligne>
        <Ligne label="Refroidissement">{v.liquideRefroidissement}</Ligne>
        <Ligne label="Liquide de freins">{v.liquideFreins}</Ligne>
      </Bloc>
      <Bloc titre="Assurance et garage">
        <Ligne label="Assureur">{v.assureur}</Ligne>
        <Ligne label="Police">{v.numeroPolice}</Ligne>
        <Ligne label="Réclamations">{tel(v.ligneReclamation)}</Ligne>
        <Ligne label="Garage">{v.garageNom}</Ligne>
        <Ligne label="Téléphone du garage">{tel(v.garageTelephone)}</Ligne>
      </Bloc>
      {"emplacementTraceur" in v && v.emplacementTraceur && (
        <Bloc titre="Traceur (administrateurs)">
          <Ligne label="Emplacement">{v.emplacementTraceur}</Ligne>
        </Bloc>
      )}
    </div>
  );
}
