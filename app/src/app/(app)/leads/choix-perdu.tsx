"use client";

import { useEffect, useState } from "react";
import { RAISONS_PERTE, NOTE_PERTE_MIN, NOTE_PERTE_MAX, type InfoPerte } from "@/lib/leads/perdu";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Fenêtre ouverte quand un lead passe à « Perdu » : raison + explication OBLIGATOIRES
 * (L'admin, 2026-11-20). Enregistrées sur le lead et dans son historique.
 */
export function ChoixPerdu({ ouvert, nom, onConfirmer, onAnnuler }: { ouvert: boolean; nom?: string; onConfirmer: (p: InfoPerte) => void; onAnnuler: () => void }) {
  const [raison, setRaison] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (ouvert) { setRaison(""); setNote(""); }
  }, [ouvert]);
  const valide = raison !== "" && note.trim().length >= NOTE_PERTE_MIN;

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onAnnuler()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Lead perdu{nom ? ` · ${nom}` : ""}</DialogTitle>
          <DialogDescription>Pourquoi l&apos;a-t-on perdu ? La raison et l&apos;explication sont obligatoires.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valide) onConfirmer({ raison, note: note.trim() });
          }}
        >
          <div className="space-y-1.5">
            <Label>Raison</Label>
            <div className="flex flex-wrap gap-1.5">
              {RAISONS_PERTE.map((r) => (
                <Button key={r} type="button" size="sm" variant={raison === r ? "default" : "outline"} onClick={() => setRaison(r)}>
                  {r}
                </Button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="perdu-note">Explication</Label>
            <Textarea
              id="perdu-note"
              rows={4}
              maxLength={NOTE_PERTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex. : a signé avec un concurrent 3 000 $ moins cher, trouvait nos délais trop longs…"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onAnnuler}>Annuler</Button>
            <Button type="submit" variant="destructive" disabled={!valide}>Marquer perdu</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
