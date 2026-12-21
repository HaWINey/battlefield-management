"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LignesEditor } from "../lignes-editor";
import { createBill, updateBill, createVendor } from "../actions";
import { ligneVide, type AcctOptions, type LigneState } from "../types";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Valeurs initiales pour l'édition d'un brouillon existant. */
export interface BillInitial {
  id: string;
  numero: string;
  vendorId: string;
  projectId: string;
  numeroFournisseur: string;
  dateEcheance: string;
  lignes: LigneState[];
}

export function BillForm({ options, bill }: { options: AcctOptions; bill?: BillInitial }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [vendorId, setVendorId] = useState(bill?.vendorId ?? "");
  const [nouveauVendor, setNouveauVendor] = useState("");
  const [projectId, setProjectId] = useState(bill?.projectId ?? "");
  const [numeroFournisseur, setNumeroFournisseur] = useState(bill?.numeroFournisseur ?? "");
  const [dateEcheance, setDateEcheance] = useState(bill?.dateEcheance ?? "");
  const [lignes, setLignes] = useState<LigneState[]>(
    bill?.lignes.length ? bill.lignes : [{ ...ligneVide }],
  );

  function submit() {
    setError(null);
    start(async () => {
      let vid = vendorId;
      if (!vid && nouveauVendor.trim()) {
        const v = await createVendor(nouveauVendor.trim());
        if (!v.ok || !v.id) { setError(v.error ?? "Erreur fournisseur"); return; }
        vid = v.id;
      }
      if (!vid) { setError("Fournisseur requis."); return; }
      const payload = { vendorId: vid, projectId: projectId || null, numeroFournisseur: numeroFournisseur || null, dateEcheance: dateEcheance || null, lignes };
      const res = bill ? await updateBill(bill.id, payload) : await createBill(payload);
      if (res.ok && res.id) router.push(`/comptabilite/fournisseurs/${res.id}`);
      else setError(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>{bill ? `Modifier ${bill.numero} (brouillon)` : "Nouvelle facture fournisseur"}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label>Fournisseur</Label>
            <ListeCherchable value={vendorId} onChange={setVendorId} vide="Choisir…" options={options.vendors.map((v) => ({ valeur: v.id, libelle: v.nom }))} />
          </div>
          <div className="space-y-1">
            <Label>…ou nouveau</Label>
            <Input placeholder="Nom du fournisseur" value={nouveauVendor} onChange={(e) => setNouveauVendor(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>N° facture fournisseur</Label>
            <Input value={numeroFournisseur} onChange={(e) => setNumeroFournisseur(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Échéance</Label>
            <Input type="date" value={dateEcheance} onChange={(e) => setDateEcheance(e.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Projet (optionnel)</Label>
            <ListeCherchable value={projectId} onChange={setProjectId} vide="Aucun" options={options.projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
          </div>
        </div>

        <LignesEditor comptes={options.comptesCharges} taxCodes={options.taxCodes} projects={options.projects} lignes={lignes} setLignes={setLignes} compteLabel="Compte de charge/actif" />
        <p className="text-xs text-muted-foreground">
          Astuce : un prix unitaire négatif crée une note de crédit fournisseur (remboursement) — les taxes suivent le signe.
        </p>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={submit} disabled={pending}>
            {pending ? "Enregistrement…" : bill ? "Enregistrer les modifications" : "Créer (brouillon)"}
          </Button>
          <Button
            variant="outline"
            onClick={() => router.push(bill ? `/comptabilite/fournisseurs/${bill.id}` : "/comptabilite/fournisseurs")}
          >
            Annuler
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
