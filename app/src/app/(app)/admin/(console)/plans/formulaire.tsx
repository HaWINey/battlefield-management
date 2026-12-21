"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { enregistrerPlan, supprimerPlanAdmin } from "./actions";

export interface PlanVue {
  id: string | null;
  code: string;
  nom: string;
  description: string | null;
  illimite: boolean;
  actif: boolean;
  features: Record<string, boolean>;
  limites: Record<string, number | null>;
  organisations: number;
}

export function FormulairePlan({ plan, fonctions, limites }: {
  plan: PlanVue;
  fonctions: { cle: string; libelle: string; categorie: string }[];
  limites: { cle: string; libelle: string; unite: string; plafond: number | null }[];
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const operateur = plan.code === "OPERATEUR";
  return (
    <form
      className="space-y-4"
      data-plan={plan.code || "nouveau"}
      action={(fd) =>
        start(async () => {
          const r = await enregistrerPlan(plan.id, fd);
          if (r.ok) {
            toast.success("Plan enregistré");
            router.refresh();
          } else toast.error(r.error ?? "Erreur");
        })
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Code</Label>
          <Input name="code" defaultValue={plan.code} required readOnly={operateur} />
        </div>
        <div className="space-y-1">
          <Label>Nom</Label>
          <Input name="nom" defaultValue={plan.nom} required />
        </div>
        <div className="space-y-1">
          <Label>Description</Label>
          <Input name="description" defaultValue={plan.description ?? ""} />
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="actif" defaultChecked={plan.actif} disabled={operateur} />Actif</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="illimite" defaultChecked={plan.illimite} disabled={operateur} />Illimité (toutes les fonctions, aucune limite)</label>
        {operateur && (<><input type="hidden" name="actif" value="on" /><input type="hidden" name="illimite" value="on" /></>)}
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Fonctions incluses</legend>
        <div className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {fonctions.map((f) => (
            <label key={f.cle} className="flex items-center gap-2">
              <input type="checkbox" name={`fonction:${f.cle}`} defaultChecked={plan.features[f.cle] === true} />
              <span>{f.libelle} <span className="text-xs text-muted-foreground">({f.categorie})</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Limites (vide = aucune limite ; stockage au plus 15 Go)</legend>
        <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {limites.map((l) => (
            <label key={l.cle} className="space-y-1">
              <span>{l.libelle} ({l.unite})</span>
              <Input name={`limite:${l.cle}`} inputMode="decimal" defaultValue={plan.limites[l.cle] ?? ""} />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{plan.id ? "Enregistrer" : "Créer le plan"}</Button>
        {plan.id && !operateur && plan.code !== "BETA" && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await supprimerPlanAdmin(plan.id!);
                if (r.ok) {
                  if (r.error) toast.warning(r.error);
                  else toast.success("Plan supprimé");
                  router.refresh();
                } else toast.error(r.error ?? "Erreur");
              })
            }
          >
            Supprimer
          </Button>
        )}
      </div>
    </form>
  );
}
