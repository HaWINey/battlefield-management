"use client";

import { useState, useTransition } from "react";
import { History, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncAdsAction } from "../marketing/actions";
import { rattraperCapiAction } from "./actions";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

function BoutonAction({ libelle, icone, faire, confirmer }: { libelle: string; icone: "sync" | "histo"; faire: () => Promise<{ ok: boolean; message?: string; error?: string }>; confirmer?: string }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);
  const Icone = icone === "sync" ? RefreshCw : History;
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={async () => {
          if (confirmer && !(await demanderConfirmation(confirmer))) return;
          startTransition(async () => {
            const r = await faire();
            setMessage({ texte: r.ok ? r.message ?? "Fait" : r.error ?? "Erreur", erreur: !r.ok });
          });
        }}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icone className="h-4 w-4" />}
        {libelle}
      </Button>
      {message && <span className={message.erreur ? "max-w-md text-right text-xs text-destructive" : "max-w-md text-right text-xs text-muted-foreground"}>{message.texte}</span>}
    </div>
  );
}

export function BoutonSynchro() {
  return <BoutonAction libelle="Synchroniser les pubs" icone="sync" faire={() => syncAdsAction()} />;
}

export function BoutonRattrapage() {
  return (
    <BoutonAction
      libelle="Rattrapage des étapes (90 j)"
      icone="histo"
      faire={() => rattraperCapiAction()}
      confirmer="Mettre en file, pour Meta, l'étape actuelle de tous les leads Meta des 90 derniers jours ? (Une seule fois suffit ; Meta ignore ce qui a plus de 7 jours.)"
    />
  );
}
