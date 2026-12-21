"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LignesEditor } from "../lignes-editor";
import { createInvoice, updateInvoice } from "../actions";
import { ligneVide, type AcctOptions, type LigneState } from "../types";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Valeurs initiales pour l'édition d'un brouillon existant. */
export interface InvoiceInitial {
  id: string;
  numero: string;
  clientId: string;
  projectId: string;
  dateEcheance: string;
  lignes: LigneState[];
}

export function InvoiceForm({ options, invoice, defaultClientId, defaultProjectId }: {
  options: AcctOptions;
  invoice?: InvoiceInitial;
  defaultClientId?: string;
  defaultProjectId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [clientId, setClientId] = useState(invoice?.clientId ?? defaultClientId ?? "");
  const [projectId, setProjectId] = useState(invoice?.projectId ?? defaultProjectId ?? "");
  const [dateEcheance, setDateEcheance] = useState(invoice?.dateEcheance ?? "");

  // Pré-remplissage : compte de produit principal (Ventes/Revenus) + taxes QC
  // standard, pour qu'une ligne soit valide sans avoir à choisir le compte.
  const cp = options.comptesProduits;
  const defautCompteId =
    (cp.find((c) => /vente|revenu|produit/i.test(c.nom)) ?? cp.find((c) => c.numero.startsWith("4")) ?? cp[0])?.id ?? "";
  const defautTaxId =
    (options.taxCodes.find((t) => t.tauxTps > 0 && t.tauxTvq > 0) ?? options.taxCodes[0])?.id ?? "";
  const ligneDefaults = { compteId: defautCompteId, taxCodeId: defautTaxId };

  const [lignes, setLignes] = useState<LigneState[]>(
    invoice?.lignes.length ? invoice.lignes : [{ ...ligneVide, ...ligneDefaults }],
  );

  function submit() {
    setError(null);
    start(async () => {
      const payload = { clientId, projectId: projectId || null, dateEcheance: dateEcheance || null, lignes };
      const res = invoice ? await updateInvoice(invoice.id, payload) : await createInvoice(payload);
      if (res.ok && res.id) router.push(`/comptabilite/factures/${res.id}`);
      else setError(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>{invoice ? `Modifier ${invoice.numero} (brouillon)` : "Nouvelle facture client"}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <Label>Client</Label>
            <ListeCherchable value={clientId} onChange={setClientId} vide="Choisir…" options={options.clients.map((c) => ({ valeur: c.id, libelle: c.name, recherche: [c.city, c.address].filter(Boolean).join(" ") }))} />
          </div>
          <div className="space-y-1">
            <Label>Projet (optionnel)</Label>
            <ListeCherchable value={projectId} onChange={setProjectId} vide="Aucun" options={options.projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
          </div>
          <div className="space-y-1">
            <Label>Échéance</Label>
            <Input type="date" value={dateEcheance} onChange={(e) => setDateEcheance(e.target.value)} />
          </div>
        </div>

        <LignesEditor comptes={options.comptesProduits} taxCodes={options.taxCodes} projects={options.projects} lignes={lignes} setLignes={setLignes} compteLabel="Compte de produit" ligneDefaults={ligneDefaults} />
        <p className="text-xs text-muted-foreground">
          Astuce : un prix unitaire négatif crée une facture de remboursement (note de crédit) — les taxes suivent le signe.
        </p>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={submit} disabled={pending}>
            {pending ? "Enregistrement…" : invoice ? "Enregistrer les modifications" : "Créer la facture (brouillon)"}
          </Button>
          <Button
            variant="outline"
            onClick={() => router.push(invoice ? `/comptabilite/factures/${invoice.id}` : "/comptabilite/factures")}
          >
            Annuler
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
