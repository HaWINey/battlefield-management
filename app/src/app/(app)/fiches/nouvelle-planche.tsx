"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TYPES_PIECE, LIBELLE_TYPE_PIECE, type TypePiece } from "@/lib/fiches/types";
import { creerPlanche } from "./planches-actions";

/** Choix de la pièce puis création de la planche, qui s'ouvre aussitôt. */
export function NouvellePlanche({ leadId, clientId }: { leadId?: string; clientId?: string }) {
  const router = useRouter();
  const [piece, setPiece] = useState<TypePiece>("CUISINE");
  const [pending, start] = useTransition();
  const creer = () =>
    start(async () => {
      const res = await creerPlanche({ piece, leadId, clientId });
      if (!res.ok) { toast.error(res.error); return; }
      router.push(`/fiches/planche/${res.id}`);
    });
  return (
    <div className="flex items-center gap-1">
      <select aria-label="Pièce" value={piece} onChange={(e) => setPiece(e.target.value as TypePiece)} className="h-9 rounded-md border bg-background px-2 text-sm">
        {TYPES_PIECE.map((t) => <option key={t} value={t}>{LIBELLE_TYPE_PIECE[t]}</option>)}
      </select>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={creer}><Plus className="h-4 w-4" /> Nouvelle planche</Button>
    </div>
  );
}
