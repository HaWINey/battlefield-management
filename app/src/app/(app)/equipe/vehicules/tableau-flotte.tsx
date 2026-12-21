import Link from "next/link";
import type { Role } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { formatCAD } from "@/lib/utils";
import { voitCouts, voitTraceur } from "@/lib/flotte/acces";
import { echeancesFlotte, employesActifs } from "@/lib/flotte/donnees";
import { equipementDuVehicule, problemesEquipement } from "@/lib/flotte/equipement";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { VehicleForm } from "./vehicule-form";
import { versInitial } from "./initial";
import { TYPE_LABEL, STATUT_LABEL } from "./labels";
import { CHARGEURS_COLONNES, type ValeurColonne } from "./colonnes-flotte";

const TON: Record<NonNullable<ValeurColonne["ton"]>, string> = {
  alerte: "font-medium text-destructive",
  attention: "font-medium text-warning",
  ok: "text-success",
  neutre: "",
};

/**
 * Tableau de la flotte (bureau) : par véhicule, l'odomètre, les entretiens dus, l'équipement à corriger, puis les
 * colonnes des autres étapes (colonnes-flotte.ts). Utilisé par /equipe (onglet Véhicules) et /equipe/vehicules.
 */
export async function TableauFlotte({ role }: { role: Role }) {
  const { db, orgId } = await prismaOrg();
  const [vehicles, vendors, conducteurs, echeances, reglages] = await Promise.all([
    db.vehicle.findMany({ orderBy: [{ actif: "desc" }, { nom: "asc" }] }),
    db.vendor.findMany({ where: { actif: true }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
    employesActifs(),
    echeancesFlotte(),
    lireReglagesFlotte(orgId),
  ]);
  const ids = vehicles.map((v) => v.id);
  const colonnes = ids.length ? await Promise.all(CHARGEURS_COLONNES.map((c) => c(ids))) : [];
  const nomConducteur = new Map(conducteurs.map((c) => [c.id, c.nom]));
  const couts = voitCouts(role);
  const nbCol = 7 + colonnes.length + (couts ? 1 : 0);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Flotte, entretiens et équipement. Le carburant et les factures s&apos;associent au véhicule depuis les dépenses ;
          les coûts se consultent dans <Link href="/comptabilite/vehicules" className="text-primary hover:underline">Comptabilité › Véhicules</Link>.
        </p>
        <VehicleForm vendors={vendors} conducteurs={conducteurs} peutTraceur={voitTraceur(role)} />
      </div>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Véhicule</TableHead>
              <TableHead>Plaque</TableHead>
              <TableHead>Conducteur</TableHead>
              <TableHead>Odomètre</TableHead>
              <TableHead>Entretien dû</TableHead>
              <TableHead>Équipement</TableHead>
              {colonnes.map((c) => <TableHead key={c.cle}>{c.titre}</TableHead>)}
              {couts && <TableHead className="text-right">Prix d&apos;achat</TableHead>}
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vehicles.length === 0 ? (
              <TableRow>
                <TableCell colSpan={nbCol} className="py-10 text-center text-muted-foreground">Aucun véhicule. Ajoutez vos camions, autos et remorques.</TableCell>
              </TableRow>
            ) : (
              vehicles.map((v) => {
                const e = echeances.get(v.id);
                const pb = problemesEquipement(equipementDuVehicule(v.equipement, reglages.gabaritEquipement));
                return (
                  <TableRow key={v.id}>
                    <TableCell>
                      <Link href={`/equipe/vehicules/${v.id}`} className="font-medium hover:underline">{v.nom}</Link>
                      {v.numeroUnite && <span className="ml-1 text-xs text-muted-foreground">({v.numeroUnite})</span>}
                      <span className="block text-xs text-muted-foreground">
                        {TYPE_LABEL[v.type]} · {[v.marque, v.modele, v.annee].filter(Boolean).join(" ") || "-"}
                        {v.statut !== "ACTIF" && <Badge variant="muted" className="ml-2">{STATUT_LABEL[v.statut]}</Badge>}
                      </span>
                    </TableCell>
                    <TableCell>{v.plaque ?? "-"}</TableCell>
                    <TableCell className="text-sm">{v.conducteurHabituelId ? nomConducteur.get(v.conducteurHabituelId) ?? "-" : "-"}</TableCell>
                    <TableCell className="tabular-nums">{v.odometre != null ? `${v.odometre.toLocaleString("fr-CA")} km` : "-"}</TableCell>
                    <TableCell className="text-sm">
                      {e?.dues.length ? (
                        <span className="font-medium text-destructive">{e.dues.map((d) => d.libelle).join(", ")}</span>
                      ) : e?.bientot.length ? (
                        <span className="text-warning">Bientôt : {e.bientot.map((d) => d.libelle).join(", ")}</span>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{pb > 0 ? <span className="font-medium text-warning">{pb} à corriger</span> : <span className="text-muted-foreground">-</span>}</TableCell>
                    {colonnes.map((c) => {
                      const val = c.valeurs.get(v.id);
                      return (
                        <TableCell key={c.cle} className="text-sm">
                          {!val ? <span className="text-muted-foreground">-</span> : val.href ? (
                            <Link href={val.href} className={`hover:underline ${TON[val.ton ?? "neutre"]}`}>{val.texte}</Link>
                          ) : (
                            <span className={TON[val.ton ?? "neutre"]}>{val.texte}</span>
                          )}
                        </TableCell>
                      );
                    })}
                    {couts && <TableCell className="text-right tabular-nums">{v.prixAchat != null ? formatCAD(Number(v.prixAchat)) : "-"}</TableCell>}
                    <TableCell className="text-right">
                      <VehicleForm vendors={vendors} conducteurs={conducteurs} peutTraceur={voitTraceur(role)} vehicle={versInitial(v, role)} />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
