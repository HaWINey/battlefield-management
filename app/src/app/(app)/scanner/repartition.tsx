"use client";

/**
 * Répartition d'une facture entre plusieurs catégories ou chantiers (parts avant taxes). Deux parts ou plus = facture
 * répartie ; la somme des parts doit égaler sous-total + pourboire (le reste est affiché en direct).
 */
import { Plus, Trash2, ListTree } from "lucide-react";
import { cn, formatCAD } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { lireMontant, montantARepartir, nouvellePart, partsDepuisLignes, projetExige, resteARepartir, type FormulaireRecu, type OptionsScan, type PartFormulaire } from "@/lib/scan/formulaire";
import type { LigneRecu } from "@/lib/scan/types";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function Repartition({
  f,
  options,
  lignes,
  onChange,
}: {
  f: FormulaireRecu;
  options: OptionsScan;
  lignes: LigneRecu[];
  onChange: (parts: PartFormulaire[]) => void;
}) {
  const parts = f.repartition;
  const reste = resteARepartir(f);
  const projets = options.projets.map((p) => ({ valeur: p.id, libelle: p.name }));

  const modifier = (cle: string, champ: Partial<PartFormulaire>) => onChange(parts.map((p) => (p.cle === cle ? { ...p, ...champ } : p)));

  const depuisLignes = () =>
    onChange(
      partsDepuisLignes(lignes, {
        categorieDefaut: f.categorie,
        projectId: f.fraisGeneraux ? "" : f.projectId,
        aRepartir: montantARepartir(f),
        categories: options.categories.map((c) => c.label),
      }),
    );

  const commencer = () => {
    // 1re part = tout le montant dans la catégorie et le projet du formulaire ; la 2e reçoit ce qu'on y enlève.
    const total = montantARepartir(f);
    onChange([
      nouvellePart({ categorie: f.categorie, projectId: f.fraisGeneraux ? "" : f.projectId, montant: total ? String(total) : "" }),
      nouvellePart({ categorie: f.categorie, projectId: "", montant: "" }),
    ]);
  };

  if (parts.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm">
        <span className="text-muted-foreground">Plusieurs catégories ou chantiers sur cette facture?</span>
        <Button type="button" variant="outline" size="sm" onClick={commencer}>
          <Plus className="h-4 w-4" /> Répartir
        </Button>
        {lignes.length > 1 && (
          <Button type="button" variant="outline" size="sm" onClick={depuisLignes}>
            <ListTree className="h-4 w-4" /> Répartir selon les {lignes.length} lignes lues
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border p-3" data-repartition>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Répartition (montants avant taxes)</p>
        <div className="flex flex-wrap gap-2">
          {lignes.length > 1 && (
            <Button type="button" variant="ghost" size="sm" onClick={depuisLignes}>
              <ListTree className="h-4 w-4" /> Selon les lignes lues
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>
            Retirer la répartition
          </Button>
        </div>
      </div>
      {parts.map((p, i) => {
        const manqueProjet = !f.fraisGeneraux && !p.projectId && projetExige(p.categorie, options.categories);
        return (
          <div key={p.cle} className="grid gap-2 rounded-md bg-muted/40 p-2 sm:grid-cols-[1fr_1fr_7rem_auto]">
            <select
              aria-label={`Catégorie de la part ${i + 1}`}
              className={selectCls}
              value={p.categorie}
              onChange={(e) => modifier(p.cle, { categorie: e.target.value })}
            >
              {options.categories.map((c) => (
                <option key={c.label} value={c.label}>{c.label}</option>
              ))}
            </select>
            <ListeCherchable
              aria-label={`Projet de la part ${i + 1}`}
              value={p.projectId}
              onChange={(v) => modifier(p.cle, { projectId: v })}
              vide={f.fraisGeneraux ? "Frais généraux" : "Aucun projet"}
              options={projets}
              className={cn(manqueProjet && "[&_button]:border-destructive")}
            />
            <Input
              aria-label={`Montant de la part ${i + 1}`}
              inputMode="decimal"
              value={p.montant}
              onChange={(e) => modifier(p.cle, { montant: e.target.value })}
              className="tabular-nums"
            />
            <Button type="button" variant="ghost" size="icon" aria-label={`Retirer la part ${i + 1}`} onClick={() => onChange(parts.filter((x) => x.cle !== p.cle))}>
              <Trash2 className="h-4 w-4" />
            </Button>
            <Input
              aria-label={`Description de la part ${i + 1}`}
              placeholder="Description (facultatif)"
              value={p.description}
              onChange={(e) => modifier(p.cle, { description: e.target.value })}
              className="sm:col-span-4"
            />
            {manqueProjet && <p className="text-xs text-destructive sm:col-span-4">Projet requis pour « {p.categorie} » (ou cochez « frais généraux »).</p>}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...parts, nouvellePart({ categorie: f.categorie, montant: reste > 0 ? String(reste) : "" })])}
        >
          <Plus className="h-4 w-4" /> Ajouter une part
        </Button>
        <p className={cn("text-sm tabular-nums", Math.abs(reste) > 0.01 ? "font-medium text-warning" : "text-success")}>
          {Math.abs(reste) <= 0.01
            ? `Réparti au complet : ${formatCAD(parts.reduce((s, x) => s + lireMontant(x.montant), 0))}`
            : reste > 0
              ? `Reste à répartir : ${formatCAD(reste)}`
              : `Réparti en trop : ${formatCAD(-reste)}`}
        </p>
      </div>
      {parts.length === 1 && <p className="text-xs text-warning">Une seule part : ajoutez-en une autre, ou retirez la répartition.</p>}
    </div>
  );
}
