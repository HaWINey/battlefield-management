"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { creerFiche } from "./actions";

/** Boutons « + Cuisine » / « + Salle de bain » : crée la fiche puis ouvre l'éditeur. */
export function NouvelleFiche({ leadId, clientId }: { leadId?: string; clientId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const creer = (type: "CUISINE" | "SALLE_DE_BAIN") =>
    start(async () => {
      const res = await creerFiche({ type, leadId, clientId });
      if (!res.ok || !res.id) { toast.error(res.error ?? "Erreur"); return; }
      router.push(`/fiches/${res.id}`);
    });
  return (
    <div className="flex gap-1">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => creer("CUISINE")}><Plus className="h-4 w-4" /> Cuisine</Button>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => creer("SALLE_DE_BAIN")}><Plus className="h-4 w-4" /> Salle de bain</Button>
    </div>
  );
}
