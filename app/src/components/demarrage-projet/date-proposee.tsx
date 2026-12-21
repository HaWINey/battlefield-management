"use client";

/** Module 16 — fiche d'un devis non signé : date de début convenue avec le client, reprise telle quelle à la signature. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { fixerDateProposee } from "@/app/(app)/projets/demarrage-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { erreurDe } from "./libelles";

export function DateDebutProposee({ quoteId, valeur }: { quoteId: string; valeur: string | null }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [date, setDate] = useState(valeur ?? "");
  const change = date !== (valeur ?? "");
  const enregistrer = () =>
    demarrer(async () => {
      const e = erreurDe(await fixerDateProposee(quoteId, date || null));
      if (e) return void toast.error(e);
      toast.success(date ? "Date de début proposée enregistrée." : "Date de début proposée retirée.");
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-end gap-2" data-date-proposee>
      <div className="space-y-1">
        <Label htmlFor="date-proposee" className="text-xs">Date de début proposée</Label>
        <Input id="date-proposee" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <Button size="sm" variant="outline" onClick={enregistrer} disabled={enCours || !change}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer</Button>
      <p className="w-full text-xs text-muted-foreground">Facultatif : à la signature, le plan du projet part de cette date (« confirmée »). Vide : premier créneau libre après le délai par défaut.</p>
    </div>
  );
}
