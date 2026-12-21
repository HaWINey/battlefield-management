"use client";

import { TPS_RATE, FACTEUR_TTC } from "@/lib/taxes";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCAD } from "@/lib/utils";
import { updateExpense } from "../../../actions";
import type { AcctOptions } from "../../../types";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Total TTC → HT + TPS 5 % + TVQ 9,975 % (taux Québec). Fonctionne aussi en négatif. */
function deduireTaxes(total: number) {
  const ht = Math.round((total / FACTEUR_TTC) * 100) / 100;
  const tps = Math.round(ht * TPS_RATE * 100) / 100;
  const tvq = Math.round((total - ht - tps) * 100) / 100;
  return { ht, tps, tvq };
}
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface ExpenseInitial {
  id: string;
  numero: string;
  date: string; // YYYY-MM-DD
  vendorId: string;
  compteId: string;
  montant: number;
  tps: number;
  tvq: number;
  compteBanqueId: string;
  projectId: string;
  note: string;
}

export function ExpenseEditForm({ options, expense }: { options: AcctOptions; expense: ExpenseInitial }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(expense.date);
  const [vendorId, setVendorId] = useState(expense.vendorId);
  const [compteId, setCompteId] = useState(expense.compteId);
  const [montant, setMontant] = useState(expense.montant);
  const [tps, setTps] = useState(expense.tps);
  const [tvq, setTvq] = useState(expense.tvq);
  const [compteBanqueId, setCompteBanqueId] = useState(expense.compteBanqueId);
  const [projectId, setProjectId] = useState(expense.projectId);
  const [note, setNote] = useState(expense.note);
  // Total TTC éditable : sert à re-répartir (déduire TPS/TVQ). Se synchronise
  // quand on modifie HT/TPS/TVQ à la main.
  const [totalStr, setTotalStr] = useState(String(r2(expense.montant + expense.tps + expense.tvq)));

  // Total réellement enregistré = HT + TPS + TVQ (source de vérité).
  const total = r2(montant + tps + tvq);

  const majMontant = (v: number) => { setMontant(v); setTotalStr(String(r2(v + tps + tvq))); };
  const majTps = (v: number) => { setTps(v); setTotalStr(String(r2(montant + v + tvq))); };
  const majTvq = (v: number) => { setTvq(v); setTotalStr(String(r2(montant + tps + v))); };

  /** Répartit le Total TTC saisi en HT + TPS + TVQ (taux QC). */
  const deduire = () => {
    const t = Number(totalStr);
    if (!Number.isFinite(t) || t === 0) return;
    const { ht, tps: dtps, tvq: dtvq } = deduireTaxes(t);
    setMontant(ht); setTps(dtps); setTvq(dtvq);
    setTotalStr(String(r2(t)));
  };

  /** Total sans taxes : tout en HT. */
  const sansTaxes = () => {
    const t = Number(totalStr);
    if (!Number.isFinite(t)) return;
    setMontant(r2(t)); setTps(0); setTvq(0);
  };

  function submit() {
    setError(null);
    start(async () => {
      const res = await updateExpense(expense.id, {
        date,
        vendorId: vendorId || null,
        compteId,
        montant,
        tps,
        tvq,
        compteBanqueId,
        projectId: projectId || null,
        note: note || null,
      });
      if (res.ok) router.push(`/comptabilite/depenses/${expense.id}`);
      else setError(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>Modifier {expense.numero}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          L&apos;écriture existante sera contrepassée et une nouvelle écriture comptabilisée avec les valeurs corrigées.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <Label>Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Fournisseur</Label>
            <ListeCherchable value={vendorId} onChange={setVendorId} vide="Aucun" options={options.vendors.map((v) => ({ valeur: v.id, libelle: v.nom }))} />
          </div>
          <div className="space-y-1">
            <Label>Compte de charge</Label>
            <ListeCherchable value={compteId} onChange={setCompteId} options={options.comptesCharges.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1">
            <Label>Montant HT</Label>
            <Input type="number" step="0.01" value={montant} onChange={(e) => majMontant(Number(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>TPS</Label>
            <Input type="number" step="0.01" value={tps} onChange={(e) => majTps(Number(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>TVQ</Label>
            <Input type="number" step="0.01" value={tvq} onChange={(e) => majTvq(Number(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>Total TTC</Label>
            <Input type="number" step="0.01" value={totalStr} onChange={(e) => setTotalStr(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={deduire}>
            Déduire TPS/TVQ du total
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={sansTaxes}>
            Aucune taxe (total = HT)
          </Button>
          <span className="text-sm text-muted-foreground">
            Sera enregistré : {formatCAD(montant)} HT + {formatCAD(tps)} TPS + {formatCAD(tvq)} TVQ ={" "}
            <span className="font-semibold text-foreground tabular-nums">{formatCAD(total)}</span>
          </span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Payé par</Label>
            <select className={selectCls} value={compteBanqueId} onChange={(e) => setCompteBanqueId(e.target.value)}>
              {options.comptesBanque.map((b) => <option key={b.id} value={b.id}>{b.numero} · {b.nom}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Projet (optionnel)</Label>
            <ListeCherchable value={projectId} onChange={setProjectId} vide="Aucun" options={options.projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
          </div>
        </div>
        <div className="space-y-1">
          <Label>Description / note</Label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={submit} disabled={pending}>
            {pending ? "Enregistrement…" : "Corriger la dépense"}
          </Button>
          <Button variant="outline" onClick={() => router.push(`/comptabilite/depenses/${expense.id}`)}>
            Annuler
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
