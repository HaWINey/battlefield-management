"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { creerPlanMaison } from "../maison-actions";

/**
 * Bouton « Plan de maison » + boîte de création, à poser dans la liste des fiches d'un client, d'un lead
 * ou d'un projet (fiches-carte.tsx). Crée le plan puis ouvre son éditeur.
 */
export function NouveauPlanMaison({ clientId, leadId, projectId }: { clientId?: string; leadId?: string; projectId?: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("Plan de la maison");
  const [pending, start] = useTransition();
  const creer = () =>
    start(async () => {
      const r = await creerPlanMaison({ nom, clientId: clientId ?? null, leadId: leadId ?? null, projectId: projectId ?? null });
      if (!r.ok || !r.id) { toast.error(r.error ?? "Erreur"); return; }
      setOuvert(false);
      router.push(`/fiches/maison/${r.id}`);
    });
  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" data-nouveau-plan-maison><Home className="h-4 w-4" /> Plan de maison</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nouveau plan de maison</DialogTitle>
          <DialogDescription>Assemblez les pièces déjà mesurées en plans d&apos;étage : murs communs, portes entre pièces, avant / après.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="nom-plan-maison">Nom</Label>
          <Input id="nom-plan-maison" className="h-14 text-base" value={nom} maxLength={120} onChange={(e) => setNom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") creer(); }} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => setOuvert(false)}>Annuler</Button>
          <Button type="button" className="h-14 text-base" disabled={pending || !nom.trim()} onClick={creer}>Créer le plan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
