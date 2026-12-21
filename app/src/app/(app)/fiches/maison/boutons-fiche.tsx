"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, FlipHorizontal2, FlipVertical2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { dupliquerFiche, enregistrerGabarit } from "../maison-actions";

/**
 * Boutons d'une fiche de mesures : dupliquer (normale ou en miroir) en une nouvelle fiche du même client,
 * ou enregistrer la pièce comme gabarit. À poser dans l'en-tête de fiches/[id]/page.tsx.
 */
export function BoutonsDuplicationFiche({ ficheId, nom }: { ficheId: string; nom: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [nomGabarit, setNomGabarit] = useState(nom);
  const [pending, start] = useTransition();

  const dupliquer = (miroir: "gauche-droite" | "haut-bas" | null) =>
    start(async () => {
      const r = await dupliquerFiche(ficheId, { miroir });
      if (!r.ok || !r.id) { toast.error(r.error ?? "Erreur"); return; }
      for (const a of r.avertissements ?? []) toast.warning(a);
      setOuvert(false);
      router.push(`/fiches/${r.id}`);
    });
  const gabarit = () =>
    start(async () => {
      const r = await enregistrerGabarit(ficheId, nomGabarit);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success("Gabarit enregistré (sans client, sans photo, sans notes).");
      setOuvert(false);
    });

  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" data-dupliquer-fiche><Copy className="h-4 w-4" /> Dupliquer…</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dupliquer « {nom} »</DialogTitle>
          <DialogDescription>La copie est une nouvelle fiche du même client : murs, éléments et diagonales. Les photos et les variantes ne sont pas copiées.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" disabled={pending} onClick={() => dupliquer(null)}><Copy /> Copie identique</Button>
          <Button type="button" variant="outline" className="h-14 text-base" disabled={pending} onClick={() => dupliquer("gauche-droite")}><FlipHorizontal2 /> Copie en miroir gauche-droite</Button>
          <Button type="button" variant="outline" className="h-14 text-base" disabled={pending} onClick={() => dupliquer("haut-bas")}><FlipVertical2 /> Copie en miroir haut-bas</Button>
        </div>
        <div className="flex gap-2 border-t pt-3">
          <Input className="h-14 text-base" value={nomGabarit} maxLength={120} onChange={(e) => setNomGabarit(e.target.value)} aria-label="Nom du gabarit" />
          <Button type="button" className="h-14 text-base" disabled={pending || !nomGabarit.trim()} onClick={gabarit}><Save /> Gabarit</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
