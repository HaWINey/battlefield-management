"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { demander } from "@/components/ui/confirmation";
import { contrepasserOperation } from "../operations-actions";

/** Contrepasse une écriture manuelle / opération (lot 6, L6-08) : écriture miroir datée du jour, jamais d'édition. */
export function BoutonContrepasser({ entryId, numero }: { entryId: string; numero: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);

  const go = async () => {
    const motif = await demander({ titre: `Contrepasser ${numero} ?`, libelle: "Motif (facultatif)", aide: "Une écriture inverse sera comptabilisée aujourd'hui.", action: "Contrepasser" });
    if (motif === null) return;
    start(async () => {
      setErreur(null);
      const r = await contrepasserOperation(entryId, motif || null);
      if (r.ok && r.id) router.push(`/comptabilite/journal/${r.id}`);
      else setErreur(r.error ?? "Erreur");
    });
  };

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="outline" size="sm" className="gap-1" onClick={go} disabled={pending}><Undo2 className="h-4 w-4" /> Contrepasser</Button>
      {erreur && <span className="text-xs text-destructive">{erreur}</span>}
    </span>
  );
}
