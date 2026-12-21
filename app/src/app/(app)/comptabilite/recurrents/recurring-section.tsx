"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Play } from "lucide-react";
import type { FrequenceRecurrence } from "@prisma/client";
import { formatCAD, formatJour } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AcctOptions } from "../types";
import { createRecurring, toggleRecurring, generateRecurringNow } from "./actions";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

const FREQ_LABEL: Record<FrequenceRecurrence, string> = {
  MENSUEL: "Mensuel",
  TRIMESTRIEL: "Trimestriel",
  SEMESTRIEL: "Semestriel",
  ANNUEL: "Annuel",
};

export interface RecurringRow {
  id: string;
  nom: string;
  actif: boolean;
  montant: number;
  frequence: FrequenceRecurrence;
  prochaineDate: string;
  compte: string;
  banque: string;
  vendor: string | null;
  project: string | null;
  taxCode: string | null;
  nbGenerees: number;
}

export function RecurringSection({ rows, options }: { rows: RecurringRow[]; options: AcctOptions }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [showForm, setShowForm] = useState(false);
  const [nom, setNom] = useState("");
  const [compteId, setCompteId] = useState("");
  const [montant, setMontant] = useState(0);
  const [taxCodeId, setTaxCodeId] = useState("");
  const [compteBanqueId, setCompteBanqueId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [frequence, setFrequence] = useState<FrequenceRecurrence>("MENSUEL");
  const [prochaineDate, setProchaineDate] = useState(aujourdhuiQuebec());

  function submit() {
    start(async () => {
      const res = await createRecurring({
        nom, compteId, montant, taxCodeId: taxCodeId || null, compteBanqueId,
        vendorId: vendorId || null, projectId: projectId || null, frequence, prochaineDate,
      });
      if (res.ok) {
        toast.success("Dépense récurrente créée");
        setShowForm(false);
        setNom(""); setMontant(0);
        router.refresh();
      } else toast.error(res.error ?? "Erreur");
    });
  }

  function generer() {
    start(async () => {
      const res = await generateRecurringNow();
      if (res.ok) { toast.success(res.message ?? "Fait"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>Dépenses récurrentes</CardTitle>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={pending} onClick={generer}>
            <Play className="h-4 w-4" /> Générer les échues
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
              <div className="space-y-1 lg:col-span-2">
                <Label>Nom (ex. Loyer entrepôt, assurance flotte)</Label>
                <Input value={nom} onChange={(e) => setNom(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Montant (avant taxes)</Label>
                <Input type="number" step="0.01" value={montant} onChange={(e) => setMontant(Number(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label>Compte de charge</Label>
                <ListeCherchable value={compteId} onChange={setCompteId} vide="Choisir…" options={options.comptesCharges.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
              </div>
              <div className="space-y-1">
                <Label>Payé par</Label>
                <select className={selectCls} value={compteBanqueId} onChange={(e) => setCompteBanqueId(e.target.value)}>
                  <option value="">Choisir…</option>
                  {options.comptesBanque.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.nom}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Taxe</Label>
                <select className={selectCls} value={taxCodeId} onChange={(e) => setTaxCodeId(e.target.value)}>
                  <option value="">Aucune</option>
                  {options.taxCodes.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Fréquence</Label>
                <select className={selectCls} value={frequence} onChange={(e) => setFrequence(e.target.value as FrequenceRecurrence)}>
                  {Object.entries(FREQ_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Première échéance</Label>
                <Input type="date" value={prochaineDate} onChange={(e) => setProchaineDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Fournisseur (optionnel)</Label>
                <ListeCherchable value={vendorId} onChange={setVendorId} vide="Aucun" options={options.vendors.map((v) => ({ valeur: v.id, libelle: v.nom }))} />
              </div>
              <div className="space-y-1">
                <Label>Projet (optionnel)</Label>
                <ListeCherchable value={projectId} onChange={setProjectId} vide="Aucun" options={options.projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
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
            Aucune dépense récurrente. Ajoutez vos frais fixes (loyer, assurances, télécoms…) —
            elles seront générées et comptabilisées automatiquement à échéance.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nom</TableHead>
                <TableHead>Fréquence</TableHead>
                <TableHead>Prochaine</TableHead>
                <TableHead>Compte</TableHead>
                <TableHead className="text-right">Montant HT</TableHead>
                <TableHead className="text-right">Générées</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className={r.actif ? "" : "opacity-50"}>
                  <TableCell className="font-medium">
                    {r.nom}
                    {r.vendor ? <span className="ml-1 text-xs text-muted-foreground">({r.vendor})</span> : null}
                    {!r.actif && <Badge variant="outline" className="ml-2">Inactive</Badge>}
                  </TableCell>
                  <TableCell>{FREQ_LABEL[r.frequence]}</TableCell>
                  <TableCell>{formatJour(r.prochaineDate)}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{r.compte}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCAD(r.montant)}{r.taxCode ? <span className="ml-1 text-xs text-muted-foreground">+{r.taxCode}</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.nbGenerees}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => start(async () => {
                        const res = await toggleRecurring(r.id);
                        if (res.ok) router.refresh(); else toast.error(res.error ?? "Erreur");
                      })}
                    >
                      {r.actif ? "Désactiver" : "Réactiver"}
                    </Button>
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
