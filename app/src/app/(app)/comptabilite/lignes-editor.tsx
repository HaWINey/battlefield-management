"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCAD } from "@/lib/utils";
import { ligneVide, type AcctOptions, type CompteOpt, type LigneState } from "./types";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export function LignesEditor({
  comptes,
  taxCodes,
  projects,
  lignes,
  setLignes,
  compteLabel = "Compte",
  ligneDefaults,
}: {
  comptes: CompteOpt[];
  taxCodes: AcctOptions["taxCodes"];
  projects: AcctOptions["projects"];
  lignes: LigneState[];
  setLignes: (l: LigneState[]) => void;
  compteLabel?: string;
  /** Valeurs pré-remplies pour chaque nouvelle ligne (ex. compte + taxes par défaut). */
  ligneDefaults?: Partial<LigneState>;
}) {
  const update = (i: number, patch: Partial<LigneState>) =>
    setLignes(lignes.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const remove = (i: number) => setLignes(lignes.filter((_, idx) => idx !== i));
  const add = () => setLignes([...lignes, { ...ligneVide, ...ligneDefaults }]);

  let sousTotal = 0, tps = 0, tvq = 0;
  for (const l of lignes) {
    const m = (Number(l.quantite) || 0) * (Number(l.prixUnitaire) || 0);
    sousTotal += m;
    const tc = taxCodes.find((t) => t.id === l.taxCodeId);
    if (tc) { tps += Math.round(m * tc.tauxTps * 100) / 100; tvq += Math.round(m * tc.tauxTvq * 100) / 100; }
  }
  const total = sousTotal + tps + tvq;

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        {lignes.map((l, i) => {
          const montant = (Number(l.quantite) || 0) * (Number(l.prixUnitaire) || 0);
          return (
            <div key={i} className="grid grid-cols-12 items-center gap-2">
              <Input className="col-span-12 md:col-span-3" placeholder="Description" value={l.description} onChange={(e) => update(i, { description: e.target.value })} />
              <Input className="col-span-3 md:col-span-1" type="number" step="0.01" placeholder="Qté" value={l.quantite} onChange={(e) => update(i, { quantite: Number(e.target.value) })} />
              <Input className="col-span-4 md:col-span-2" type="number" step="0.01" placeholder="Prix unit." value={l.prixUnitaire} onChange={(e) => update(i, { prixUnitaire: Number(e.target.value) })} />
              <ListeCherchable className="col-span-5 md:col-span-2" value={l.compteId} onChange={(v) => update(i, { compteId: v })} vide={`${compteLabel}…`} options={comptes.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
              <select className={`${selectCls} col-span-4 md:col-span-2`} value={l.taxCodeId} onChange={(e) => update(i, { taxCodeId: e.target.value })}>
                <option value="">Taxe…</option>
                {taxCodes.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
              </select>
              <ListeCherchable className="col-span-6 md:col-span-1" value={l.projectId} onChange={(v) => update(i, { projectId: v })} vide="Projet…" options={projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
              <div className="col-span-5 md:col-span-1 text-right text-sm tabular-nums">{formatCAD(montant)}</div>
              <button type="button" onClick={() => remove(i)} className="col-span-1 text-muted-foreground hover:text-destructive">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={add} className="gap-2">
        <Plus className="h-4 w-4" /> Ajouter une ligne
      </Button>
      <div className="ml-auto w-full max-w-xs space-y-1 border-t pt-2 text-sm">
        <div className="flex justify-between"><span className="text-muted-foreground">Sous-total</span><span className="tabular-nums">{formatCAD(sousTotal)}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">TPS (5 %)</span><span className="tabular-nums">{formatCAD(tps)}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">TVQ (9,975 %)</span><span className="tabular-nums">{formatCAD(tvq)}</span></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span className="tabular-nums">{formatCAD(total)}</span></div>
      </div>
    </div>
  );
}
