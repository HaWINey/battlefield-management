import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Fuel, Wrench, Gauge } from "lucide-react";
import { requireFinance } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TYPE_LABEL, STATUT_LABEL } from "@/app/(app)/equipe/vehicules/labels";

export const dynamic = "force-dynamic";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b py-1.5 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right tabular-nums">{children ?? "—"}</span>
    </div>
  );
}

export default async function VehiculeFichePage({ params }: { params: { id: string } }) {
  const { db } = await prismaOrg();
  await requireFinance();
  const v = await db.vehicle.findUnique({
    where: { id: params.id },
    include: { vendor: { select: { nom: true } }, fixedAsset: true },
  });
  if (!v) notFound();

  const [expenses, bills] = await Promise.all([
    db.expense.findMany({
      where: { vehicleId: v.id },
      orderBy: { date: "desc" },
      select: {
        id: true, numero: true, date: true, montant: true, odometre: true, litres: true,
        compte: { select: { numero: true, nom: true } },
        project: { select: { id: true, name: true } },
      },
    }),
    db.bill.findMany({
      where: { vehicleId: v.id, statut: { not: "BROUILLON" } },
      orderBy: { date: "desc" },
      select: { id: true, numero: true, date: true, sousTotal: true, vendor: { select: { nom: true } } },
    }),
  ]);

  // Ventilation des coûts.
  let carburant = 0, entretien = 0, assurance = 0, autres = 0;
  let litresTotal = 0;
  for (const e of expenses) {
    const m = Number(e.montant);
    if (e.compte.numero === "6100") { carburant += m; if (e.litres) litresTotal += Number(e.litres); }
    else if (e.compte.numero === "6110") entretien += m;
    else if (e.compte.numero === "6120") assurance += m;
    else autres += m;
  }
  const facturesTotal = bills.reduce((s, b) => s + Number(b.sousTotal), 0);
  const exploitation = carburant + entretien + assurance + autres + facturesTotal;

  // Amortissement cumulé (écritures AMORTISSEMENT non contrepassées de l'immobilisation).
  let amortCumule = 0;
  if (v.fixedAssetId) {
    const lignes = await db.journalLine.findMany({
      where: {
        credit: { gt: 0 },
        journalEntry: { sourceType: "AMORTISSEMENT", sourceId: { startsWith: v.fixedAssetId }, reversedBy: null, reversalOfId: null },
      },
      select: { credit: true },
    });
    amortCumule = lignes.reduce((s, l) => s + Number(l.credit), 0);
  }
  const coutAcquisition = v.fixedAsset ? Number(v.fixedAsset.coutAcquisition) : (v.prixAchat != null ? Number(v.prixAchat) : null);
  const valeurNette = coutAcquisition != null ? Math.round((coutAcquisition - amortCumule) * 100) / 100 : null;

  // Coût/km + consommation à partir des relevés d'odomètre.
  const releves = expenses.filter((e) => e.odometre != null).map((e) => e.odometre!).sort((a, b) => a - b);
  const kmParcourus = releves.length >= 2 ? releves[releves.length - 1] - releves[0] : 0;
  const coutParKm = kmParcourus > 0 ? exploitation / kmParcourus : null;
  const conso = kmParcourus > 0 && litresTotal > 0 ? (litresTotal / kmParcourus) * 100 : null;

  return (
    <div>
      <Link href="/comptabilite/vehicules" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Véhicules
      </Link>
      <PageHeader title={v.nom} description={[v.marque, v.modele, v.annee].filter(Boolean).join(" ") || undefined}>
        <Badge variant={v.statut === "ACTIF" ? "success" : "muted"}>{STATUT_LABEL[v.statut]}</Badge>
        <span className="text-sm text-muted-foreground">{TYPE_LABEL[v.type]}</span>
        <Link href={`/equipe/vehicules/${v.id}`} className="text-sm text-primary hover:underline">Fiche, entretien et équipement</Link>
      </PageHeader>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="pt-6"><p className="flex items-center gap-1 text-xs text-muted-foreground"><Fuel className="h-3 w-3" /> Carburant</p><p className="text-2xl font-bold tabular-nums">{formatCAD(carburant)}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="flex items-center gap-1 text-xs text-muted-foreground"><Wrench className="h-3 w-3" /> Entretien</p><p className="text-2xl font-bold tabular-nums">{formatCAD(entretien)}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Exploitation (total)</p><p className="text-2xl font-bold tabular-nums">{formatCAD(exploitation)}</p></CardContent></Card>
        <Card><CardContent className="pt-6"><p className="flex items-center gap-1 text-xs text-muted-foreground"><Gauge className="h-3 w-3" /> Coût / km</p><p className="text-2xl font-bold tabular-nums">{coutParKm != null ? formatCAD(coutParKm) : "—"}</p></CardContent></Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Dépenses (carburant, entretien…)</CardTitle></CardHeader>
            <CardContent className="p-0">
              {expenses.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Aucune dépense associée à ce véhicule.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>N°</TableHead><TableHead>Date</TableHead><TableHead>Poste</TableHead>
                      <TableHead>Odomètre</TableHead><TableHead>Projet</TableHead><TableHead className="text-right">Montant</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenses.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium"><Link href={`/comptabilite/depenses/${e.id}`} className="hover:underline">{e.numero}</Link></TableCell>
                        <TableCell>{formatDate(e.date)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{e.compte.numero} · {e.compte.nom}</TableCell>
                        <TableCell className="tabular-nums">{e.odometre != null ? `${e.odometre.toLocaleString("fr-CA")} km` : "—"}</TableCell>
                        <TableCell className="text-sm">{e.project ? <Link href={`/projets/${e.project.id}`} className="hover:underline">{e.project.name}</Link> : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCAD(Number(e.montant))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {bills.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Factures fournisseur liées</CardTitle></CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>N°</TableHead><TableHead>Date</TableHead><TableHead>Fournisseur</TableHead><TableHead className="text-right">Montant</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {bills.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell className="font-medium"><Link href={`/comptabilite/fournisseurs/${b.id}`} className="hover:underline">{b.numero}</Link></TableCell>
                        <TableCell>{formatDate(b.date)}</TableCell>
                        <TableCell>{b.vendor.nom}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCAD(Number(b.sousTotal))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Identité</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <Row label="Type">{TYPE_LABEL[v.type]}</Row>
              <Row label="Plaque">{v.plaque ?? "—"}</Row>
              <Row label="Année">{v.annee ?? "—"}</Row>
              <Row label="NIV (VIN)">{v.vin ?? "—"}</Row>
              <Row label="Odomètre">{v.odometre != null ? `${v.odometre.toLocaleString("fr-CA")} km` : "—"}</Row>
              {conso != null && <Row label="Consommation">{conso.toFixed(1)} L/100 km</Row>}
              {kmParcourus > 0 && <Row label="Km suivis">{kmParcourus.toLocaleString("fr-CA")} km</Row>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Achat &amp; amortissement</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <Row label="Prix d'achat">{coutAcquisition != null ? formatCAD(coutAcquisition) : "—"}</Row>
              <Row label="Date d'achat">{v.dateAchat ? formatDate(v.dateAchat) : "—"}</Row>
              <Row label="Fournisseur">{v.vendor?.nom ?? "—"}</Row>
              <Row label="Immobilisation">{v.fixedAsset ? "Oui (amortie)" : "Non"}</Row>
              <Row label="Amort. cumulé">{amortCumule > 0 ? formatCAD(amortCumule) : "—"}</Row>
              <Row label="Valeur nette">{valeurNette != null ? formatCAD(valeurNette) : "—"}</Row>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Coûts (HT)</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <Row label="Carburant">{formatCAD(carburant)}</Row>
              <Row label="Entretien">{formatCAD(entretien)}</Row>
              <Row label="Immat. / assurance">{formatCAD(assurance)}</Row>
              {autres > 0 && <Row label="Autres">{formatCAD(autres)}</Row>}
              {facturesTotal > 0 && <Row label="Factures fournisseur">{formatCAD(facturesTotal)}</Row>}
              <div className="flex justify-between gap-3 border-t pt-2 text-sm font-semibold">
                <span>Exploitation</span><span className="tabular-nums">{formatCAD(exploitation)}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
