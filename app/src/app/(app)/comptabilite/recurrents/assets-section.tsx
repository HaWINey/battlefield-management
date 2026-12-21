"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, CalendarCheck } from "lucide-react";
import type { MethodeAmortissement } from "@prisma/client";
import { formatCAD, formatJour } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createAsset, toggleAsset, postAmortissementMois } from "./actions";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

interface CompteOpt { id: string; numero: string; nom: string }

export interface AssetRow {
  id: string;
  nom: string;
  categorie: string | null;
  actif: boolean;
  cout: number;
  residuelle: number;
  methode: MethodeAmortissement;
  tauxOuDuree: number;
  dateAcquisition: string;
  cumul: number;
  dotationMensuelle: number;
  compteActif: string;
}

export function AssetsSection({
  rows,
  comptesActif,
  comptesCharges,
}: {
  rows: AssetRow[];
  comptesActif: CompteOpt[];
  comptesCharges: CompteOpt[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [showForm, setShowForm] = useState(false);
  const [mois, setMois] = useState(new Date().toISOString().slice(0, 7));

  const [nom, setNom] = useState("");
  const [categorie, setCategorie] = useState("");
  const [cout, setCout] = useState(0);
  const [dateAcq, setDateAcq] = useState(aujourdhuiQuebec());
  const [methode, setMethode] = useState<MethodeAmortissement>("LINEAIRE");
  const [tauxOuDuree, setTauxOuDuree] = useState(5);
  const [residuelle, setResiduelle] = useState(0);
  const [compteActifId, setCompteActifId] = useState("");
  const [compteAmortId, setCompteAmortId] = useState("");
  const [compteDotationId, setCompteDotationId] = useState("");

  function submit() {
    start(async () => {
      const res = await createAsset({
        nom, categorie: categorie || null, coutAcquisition: cout, dateAcquisition: dateAcq,
        methodeAmortissement: methode, tauxOuDuree, valeurResiduelle: residuelle,
        compteActifId, compteAmortCumuleId: compteAmortId, compteDotationId,
      });
      if (res.ok) {
        toast.success("Immobilisation créée");
        setShowForm(false);
        setNom(""); setCout(0);
        router.refresh();
      } else toast.error(res.error ?? "Erreur");
    });
  }

  function posterMois(assetId?: string) {
    start(async () => {
      const res = await postAmortissementMois(mois, assetId);
      if (res.ok) { toast.success(res.message ?? "Fait"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>Immobilisations &amp; amortissement</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="month"
            value={mois}
            onChange={(e) => setMois(e.target.value)}
            className="h-9 w-40"
            aria-label="Mois d'amortissement"
          />
          <Button size="sm" variant="outline" disabled={pending || rows.every((r) => !r.actif)} onClick={() => posterMois()}>
            <CalendarCheck className="h-4 w-4" /> Poster le mois
          </Button>
          <Button size="sm" disabled={pending} onClick={() => setShowForm((v) => !v)}>
            <Plus className="h-4 w-4" /> Nouvelle
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {showForm && (
          <div className="rounded-md border p-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label>Nom (ex. Pelle Kubota KX-040)</Label>
                <Input value={nom} onChange={(e) => setNom(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Catégorie (optionnel)</Label>
                <Input value={categorie} onChange={(e) => setCategorie(e.target.value)} placeholder="Machinerie, véhicule…" />
              </div>
              <div className="space-y-1">
                <Label>Coût d&apos;acquisition</Label>
                <Input type="number" step="0.01" value={cout} onChange={(e) => setCout(Number(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label>Date d&apos;acquisition</Label>
                <Input type="date" value={dateAcq} onChange={(e) => setDateAcq(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Méthode</Label>
                <select className={selectCls} value={methode} onChange={(e) => setMethode(e.target.value as MethodeAmortissement)}>
                  <option value="LINEAIRE">Linéaire</option>
                  <option value="DEGRESSIF">Dégressif</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>{methode === "LINEAIRE" ? "Durée (années)" : "Taux annuel (ex. 0,30)"}</Label>
                <Input type="number" step="0.01" value={tauxOuDuree} onChange={(e) => setTauxOuDuree(Number(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label>Valeur résiduelle</Label>
                <Input type="number" step="0.01" value={residuelle} onChange={(e) => setResiduelle(Number(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label>Compte d&apos;actif</Label>
                <ListeCherchable value={compteActifId} onChange={setCompteActifId} vide="Choisir…" options={comptesActif.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
              </div>
              <div className="space-y-1">
                <Label>Amortissement cumulé (contre-actif)</Label>
                <ListeCherchable value={compteAmortId} onChange={setCompteAmortId} vide="Choisir…" options={comptesActif.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
              </div>
              <div className="space-y-1">
                <Label>Compte de dotation (charge)</Label>
                <ListeCherchable value={compteDotationId} onChange={setCompteDotationId} vide="Choisir…" options={comptesCharges.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <Button onClick={submit} disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
              <Button variant="outline" onClick={() => setShowForm(false)}>Annuler</Button>
            </div>
          </div>
        )}

        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Aucune immobilisation. Ajoutez machinerie, véhicules et équipements pour
            comptabiliser leur amortissement mensuel en un clic.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Immobilisation</TableHead>
                <TableHead>Acquisition</TableHead>
                <TableHead className="text-right">Coût</TableHead>
                <TableHead className="text-right">Amort. cumulé</TableHead>
                <TableHead className="text-right">VNC</TableHead>
                <TableHead className="text-right">Dotation / mois</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className={r.actif ? "" : "opacity-50"}>
                  <TableCell className="font-medium">
                    {r.nom}
                    {r.categorie ? <span className="ml-1 text-xs text-muted-foreground">({r.categorie})</span> : null}
                    {!r.actif && <Badge variant="outline" className="ml-2">Inactive</Badge>}
                  </TableCell>
                  <TableCell>{formatJour(r.dateAcquisition)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCAD(r.cout)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCAD(r.cumul)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCAD(r.cout - r.cumul)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.dotationMensuelle > 0 ? formatCAD(r.dotationMensuelle) : <span className="text-muted-foreground">amortie</span>}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {r.actif && r.dotationMensuelle > 0 && (
                        <Button variant="ghost" size="sm" disabled={pending} onClick={() => posterMois(r.id)}>
                          Poster
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        onClick={() => start(async () => {
                          const res = await toggleAsset(r.id);
                          if (res.ok) router.refresh(); else toast.error(res.error ?? "Erreur");
                        })}
                      >
                        {r.actif ? "Désactiver" : "Réactiver"}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
