"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightCircle, Handshake } from "lucide-react";
import type { LeadEntrepriseStatus } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { setLeadsStatut, setLeadsCategorie, convertirEnProspect, convertirEnSousTraitants } from "../actions";

const STATUT_LABEL: Record<LeadEntrepriseStatus, string> = {
  NEW: "Nouveau",
  ENRICHED: "Enrichi",
  QUALIFIED: "Qualifié",
  CONTACTED: "Contacté",
  REJECTED: "Rejeté",
};

export function LeadActions({
  id,
  statut,
  categorie,
  categories,
}: {
  id: string;
  statut: LeadEntrepriseStatus;
  categorie: string | null;
  categories: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cat, setCat] = useState(categorie ?? "");

  const enregistrerCat = () => {
    const c = cat.trim();
    if (c === (categorie ?? "")) return;
    if (!c) {
      toast.error("Catégorie vide");
      return;
    }
    start(async () => {
      const r = await setLeadsCategorie([id], c);
      if (r.ok) {
        toast.success("Catégorie enregistrée");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Actions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">Catégorie</label>
          <Input
            list="fiche-cat-list"
            value={cat}
            disabled={pending}
            placeholder="paysagement, pavage, excavation…"
            onChange={(e) => setCat(e.target.value)}
            onBlur={enregistrerCat}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enregistrerCat(); } }}
          />
          <datalist id="fiche-cat-list">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">Statut</label>
          <select
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            defaultValue={statut}
            disabled={pending}
            onChange={(e) =>
              start(async () => {
                const r = await setLeadsStatut([id], e.target.value as LeadEntrepriseStatus);
                if (r.ok) {
                  toast.success("Statut mis à jour");
                  router.refresh();
                } else toast.error(r.error ?? "Erreur");
              })
            }
          >
            {Object.entries(STATUT_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>

        <Button
          variant="outline"
          className="w-full justify-start"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await convertirEnProspect(id);
              if (r.ok && r.id) {
                toast.success("Prospect créé");
                router.push(`/leads/${r.id}`);
              } else toast.error(r.error ?? "Erreur");
            })
          }
        >
          <ArrowRightCircle className="h-4 w-4" /> Convertir en prospect
        </Button>

        <Button
          variant="outline"
          className="w-full justify-start"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await convertirEnSousTraitants([id]);
              if (r.ok) {
                toast.success((r.crees ?? 0) > 0 ? "Ajouté aux sous-traitants" : "Déjà présent dans les sous-traitants");
                router.refresh();
              } else toast.error(r.error ?? "Erreur");
            })
          }
        >
          <Handshake className="h-4 w-4" /> Ajouter aux sous-traitants
        </Button>
      </CardContent>
    </Card>
  );
}
