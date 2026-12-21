"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PencilRuler } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LIBELLE_TYPE_PIECE, TYPES_PIECE, type TypePiece } from "@/lib/fiches/types";
import { creerCroquis } from "./croquis-actions";

/** « Croquis de mesures » : nomme la pièce, choisit son type, puis ouvre le tableau blanc. */
export function BoutonCroquis({ projectId, leadId, clientId }: { projectId?: string; leadId?: string; clientId?: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("");
  const [pending, start] = useTransition();
  const creer = (type: TypePiece) =>
    start(async () => {
      const r = await creerCroquis({ type, nom, projectId, leadId, clientId });
      if (!r.ok || !r.id) { toast.error(r.error ?? "Erreur"); return; }
      router.push(`/fiches/${r.id}/croquis`);
    });
  return (
    <>
      <Button type="button" size="sm" data-bouton-croquis onClick={() => setOuvert(true)}>
        <PencilRuler className="h-4 w-4" /> Croquis de mesures
      </Button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nouvelle pièce</DialogTitle>
            <DialogDescription>Choisissez le type, puis dessinez la pièce au doigt. Le « + » de chaque mur sert à la mesure, aux photos, aux ouvertures et aux armoires existantes.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Nom de la pièce" data-nom-nouvelle-piece className="h-11" placeholder="Nom (ex. Cuisine du rez-de-chaussée)" value={nom} maxLength={120} onChange={(e) => setNom(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            {TYPES_PIECE.map((t) => (
              <Button key={t} type="button" variant={t === "CUISINE" || t === "SALLE_DE_BAIN" ? "default" : "outline"} className="h-12 rounded-full" disabled={pending}
                data-creer-croquis={t} onClick={() => creer(t)}>
                {LIBELLE_TYPE_PIECE[t]}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
