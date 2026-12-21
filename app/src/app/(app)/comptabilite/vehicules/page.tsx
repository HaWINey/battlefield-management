import Link from "next/link";
import { Truck } from "lucide-react";
import { requireFinance } from "@/lib/session";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ComptabiliteNav } from "../comptabilite-nav";
import { getVehiculesCouts } from "./data";
import { TYPE_LABEL, STATUT_LABEL } from "@/app/(app)/equipe/vehicules/labels";

export const dynamic = "force-dynamic";

export default async function VehiculesComptaPage() {
  await requireFinance();
  const { vehicules, couts } = await getVehiculesCouts();

  const tot = { carburant: 0, entretien: 0, exploitation: 0, amort: 0, nette: 0 };
  for (const v of vehicules) {
    const c = couts.get(v.id)!;
    tot.carburant += c.carburant;
    tot.entretien += c.entretien;
    tot.exploitation += c.exploitation;
    tot.amort += c.amortCumule;
    tot.nette += c.valeurNette ?? 0;
  }

  return (
    <div>
      <PageHeader title="Comptabilité" description="Facturation, dépenses, taxes et états financiers" />
      <ComptabiliteNav />

      <div className="mb-6 flex items-center gap-2">
        <Truck className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold">Véhicules &amp; remorques</h2>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Carburant (cumul)</p><p className="text-2xl font-bold tabular-nums">{formatCAD(tot.carburant)}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Entretien (cumul)</p><p className="text-2xl font-bold tabular-nums">{formatCAD(tot.entretien)}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Coûts d&apos;exploitation</p><p className="text-2xl font-bold tabular-nums">{formatCAD(tot.exploitation)}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Valeur nette (flotte)</p><p className="text-2xl font-bold tabular-nums">{formatCAD(tot.nette)}</p></CardContent></Card>
      </div>

      {vehicules.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Aucun véhicule. Ajoutez vos camions/remorques dans <Link href="/equipe" className="text-primary hover:underline">Équipe › Véhicules</Link>.
        </p>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Véhicule</TableHead>
                <TableHead>Odomètre</TableHead>
                <TableHead className="text-right">Carburant</TableHead>
                <TableHead className="text-right">Entretien</TableHead>
                <TableHead className="text-right">Exploitation</TableHead>
                <TableHead className="text-right">Amort. cumulé</TableHead>
                <TableHead className="text-right">Valeur nette</TableHead>
                <TableHead>Statut</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vehicules.map((v) => {
                const c = couts.get(v.id)!;
                return (
                  <TableRow key={v.id}>
                    <TableCell>
                      <Link href={`/comptabilite/vehicules/${v.id}`} className="font-medium hover:underline">{v.nom}</Link>
                      <span className="block text-xs text-muted-foreground">{TYPE_LABEL[v.type]}{v.plaque ? ` · ${v.plaque}` : ""}</span>
                    </TableCell>
                    <TableCell className="tabular-nums">{v.odometre != null ? `${v.odometre.toLocaleString("fr-CA")} km` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCAD(c.carburant)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCAD(c.entretien)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatCAD(c.exploitation)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{c.amortCumule > 0 ? formatCAD(c.amortCumule) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.valeurNette != null ? formatCAD(c.valeurNette) : "—"}</TableCell>
                    <TableCell><Badge variant={v.statut === "ACTIF" ? "success" : "muted"}>{STATUT_LABEL[v.statut]}</Badge></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Montants hors taxes. L&apos;amortissement se comptabilise dans <Link href="/comptabilite/recurrents" className="text-primary hover:underline">Récurrents › Immobilisations</Link>.
      </p>
    </div>
  );
}
