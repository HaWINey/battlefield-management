"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { closePeriod, reopenLastPeriod } from "../treso-actions";

export function ClotureForm({ clotureCourante, peutRouvrir, dateProposee }: { clotureCourante: string | null; peutRouvrir: boolean; dateProposee?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(dateProposee ?? ""); // L6-10 : dernier jour du mois vérifié par l'assistant
  const [note, setNote] = useState("");

  const close = () => start(async () => {
    setError(null);
    const r = await closePeriod(date, note);
    if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
  });
  const reopen = () => start(async () => {
    setError(null);
    const r = await reopenLastPeriod();
    if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
  });

  return (
    <Card>
      <CardHeader><CardTitle>État de la clôture</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-md border p-3 text-sm">
          {clotureCourante ? (
            <p className="flex items-center gap-2"><Lock className="h-4 w-4 text-warning" /> Écritures verrouillées jusqu'au <strong>{clotureCourante}</strong> inclus.</p>
          ) : (
            <p className="flex items-center gap-2"><Unlock className="h-4 w-4 text-success" /> Aucune période fermée — toutes les dates sont ouvertes.</p>
          )}
        </div>

        <div className="space-y-1"><Label>Fermer jusqu'au (inclus)</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="space-y-1"><Label>Note (optionnel)</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : fin d'exercice 2025" /></div>
        <p className="text-xs text-muted-foreground">Après la clôture, aucune écriture ne pourra être comptabilisée à cette date ou avant. Les corrections se font par contrepassation à une date ultérieure.</p>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={close} disabled={pending || !date} className="gap-2"><Lock className="h-4 w-4" /> Fermer la période</Button>
          {peutRouvrir && clotureCourante && (
            <Button variant="outline" onClick={reopen} disabled={pending} className="gap-2"><Unlock className="h-4 w-4" /> Rouvrir la dernière</Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
