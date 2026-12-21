"use client";

import { FACTEUR_TTC } from "@/lib/taxes";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCAD } from "@/lib/utils";
import { createExpense } from "../actions";
import type { AcctOptions } from "../types";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function ExpenseForm({ options }: { options: AcctOptions }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(aujourdhuiQuebec());
  const [compteId, setCompteId] = useState("");
  const [montant, setMontant] = useState(0);
  const [taxCodeId, setTaxCodeId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [odometre, setOdometre] = useState("");
  const [litres, setLitres] = useState("");
  const [compteBanqueId, setCompteBanqueId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [note, setNote] = useState("");

  const tc = options.taxCodes.find((t) => t.id === taxCodeId);
  const tps = tc ? Math.round(montant * tc.tauxTps * 100) / 100 : 0;
  const tvq = tc ? Math.round(montant * tc.tauxTvq * 100) / 100 : 0;
  const total = montant + tps + tvq;

  const compteParNumero = (numero: string) => options.comptesCharges.find((c) => c.numero === numero)?.id ?? "";
  const choisirVehicule = (id: string) => {
    setVehicleId(id);
    const v = options.vehicules.find((x) => x.id === id);
    if (v?.odometre != null && !odometre) setOdometre(String(v.odometre));
  };

  function submit() {
    setError(null);
    start(async () => {
      const res = await createExpense({
        date, compteId, montant, taxCodeId: taxCodeId || null, projectId: projectId || null,
        vehicleId: vehicleId || null,
        odometre: odometre ? Number(odometre) : null,
        litres: litres ? Number(litres) : null,
        compteBanqueId, vendorId: vendorId || null, note: note || null,
      });
      if (res.ok) router.push("/comptabilite/depenses");
      else setError(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>Nouvelle dépense</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label>Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Compte de charge</Label>
            <ListeCherchable value={compteId} onChange={setCompteId} vide="Choisir…" options={options.comptesCharges.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
          </div>
          <div className="space-y-1">
            <Label>Montant (avant taxes)</Label>
            <Input type="number" step="0.01" value={montant} onChange={(e) => setMontant(Number(e.target.value))} />
            {montant > 0 && (
              <button
                type="button"
                onClick={() => {
                  // J'ai juste le total TTC → convertir en HT et appliquer TPS+TVQ
                  setMontant(Math.round((montant / FACTEUR_TTC) * 100) / 100);
                  const tc = options.taxCodes.find((t) => t.code === "TPS_TVQ");
                  if (tc) setTaxCodeId(tc.id);
                }}
                className="text-xs text-primary underline-offset-2 hover:underline"
              >
                C&apos;est le total taxes incluses? Déduire la TPS/TVQ
              </button>
            )}
          </div>
          <div className="space-y-1">
            <Label>Taxe</Label>
            <select className={selectCls} value={taxCodeId} onChange={(e) => setTaxCodeId(e.target.value)}>
              <option value="">Aucune</option>
              {options.taxCodes.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Payé par</Label>
            <select className={selectCls} value={compteBanqueId} onChange={(e) => setCompteBanqueId(e.target.value)}>
              <option value="">Choisir…</option>
              {options.comptesBanque.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.nom}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Projet (optionnel)</Label>
            <ListeCherchable value={projectId} onChange={setProjectId} vide="Aucun" options={options.projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
          </div>
          <div className="space-y-1">
            <Label>Fournisseur (optionnel)</Label>
            <ListeCherchable value={vendorId} onChange={setVendorId} vide="Aucun" options={options.vendors.map((v) => ({ valeur: v.id, libelle: v.nom }))} />
          </div>
          <div className="space-y-1">
            <Label>Véhicule (optionnel)</Label>
            <select className={selectCls} value={vehicleId} onChange={(e) => choisirVehicule(e.target.value)}>
              <option value="">Aucun</option>
              {options.vehicules.map((v) => <option key={v.id} value={v.id}>{v.nom}</option>)}
            </select>
            {vehicleId && (
              <div className="flex flex-wrap gap-1 pt-1 text-xs">
                <button type="button" onClick={() => setCompteId(compteParNumero("6100"))} className="rounded border px-2 py-0.5 text-primary hover:bg-muted" disabled={!compteParNumero("6100")}>Carburant</button>
                <button type="button" onClick={() => setCompteId(compteParNumero("6110"))} className="rounded border px-2 py-0.5 text-primary hover:bg-muted" disabled={!compteParNumero("6110")}>Entretien</button>
                <button type="button" onClick={() => setCompteId(compteParNumero("6120"))} className="rounded border px-2 py-0.5 text-primary hover:bg-muted" disabled={!compteParNumero("6120")}>Immat./assurance</button>
              </div>
            )}
          </div>
          {vehicleId && (
            <>
              <div className="space-y-1">
                <Label>Odomètre (km)</Label>
                <Input type="number" min={0} value={odometre} onChange={(e) => setOdometre(e.target.value)} placeholder="au plein" />
              </div>
              <div className="space-y-1">
                <Label>Litres (optionnel)</Label>
                <Input type="number" step="0.01" min={0} value={litres} onChange={(e) => setLitres(e.target.value)} />
              </div>
            </>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label>Note</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>

        <div className="ml-auto w-full max-w-xs space-y-1 border-t pt-2 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Sous-total</span><span className="tabular-nums">{formatCAD(montant)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">TPS</span><span className="tabular-nums">{formatCAD(tps)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">TVQ</span><span className="tabular-nums">{formatCAD(tvq)}</span></div>
          <div className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span className="tabular-nums">{formatCAD(total)}</span></div>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={submit} disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer et comptabiliser"}</Button>
          <Button variant="outline" onClick={() => router.push("/comptabilite/depenses")}>Annuler</Button>
        </div>
      </CardContent>
    </Card>
  );
}
