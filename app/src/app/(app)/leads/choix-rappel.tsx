"use client";

import { useEffect, useState } from "react";
import type { LeadStage } from "@prisma/client";
import { leadStageLabel } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Étapes qui demandent « Quand le recontacter ? » (miroir de ETAPES_AVEC_DATE, lib/leads/etapes.ts). */
export const ETAPES_AVEC_DATE: LeadStage[] = ["PAS_SUR", "PLUS_TARD"];
const DELAI: Partial<Record<LeadStage, number>> = { PAS_SUR: 14, PLUS_TARD: 60 };

const jourLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dans = (jours: number) => jourLocal(new Date(Date.now() + jours * 86_400_000));

/**
 * Fenêtre ouverte quand un lead passe à « Pas sûr » ou « Plus tard » : les suivis automatiques
 * s'arrêtent et une tâche « Recontacter » est créée à la date choisie.
 */
export function ChoixRappel({ stage, nom, onConfirmer, onAnnuler }: { stage: LeadStage | null; nom?: string; onConfirmer: (date: string) => void; onAnnuler: () => void }) {
  const [date, setDate] = useState("");
  useEffect(() => {
    if (stage) setDate(dans(DELAI[stage] ?? 14));
  }, [stage]);
  const raccourcis: [string, number][] = [["2 semaines", 14], ["1 mois", 30], ["3 mois", 91], ["6 mois", 182]];

  return (
    <Dialog open={stage !== null} onOpenChange={(o) => !o && onAnnuler()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{stage ? leadStageLabel[stage] : ""}{nom ? ` · ${nom}` : ""}</DialogTitle>
          <DialogDescription>Les suivis automatiques (textos et courriels) s&apos;arrêtent. Quand veux-tu qu&apos;on te rappelle de le recontacter ?</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {raccourcis.map(([lib, j]) => (
              <Button key={lib} type="button" size="sm" variant={date === dans(j) ? "default" : "outline"} onClick={() => setDate(dans(j))}>
                {lib}
              </Button>
            ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor="rappel-le">Date du rappel</Label>
            <Input id="rappel-le" type="date" value={date} min={dans(0)} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onAnnuler}>Annuler</Button>
          <Button type="button" disabled={!date} onClick={() => onConfirmer(date)}>Confirmer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
