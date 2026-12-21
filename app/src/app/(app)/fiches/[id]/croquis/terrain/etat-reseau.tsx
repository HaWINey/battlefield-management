"use client";

import { AlertTriangle, CloudOff, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ElementFile } from "@/lib/fiches/hors-ligne/file";

/**
 * Bandeau discret mais clair de l'état du réseau du relevé :
 *   « Hors ligne : 4 mesures et 2 photos en attente. Rien n'est perdu : tout part au retour du réseau. »
 * En ligne avec des envois en cours : « Envoi de 2 photos… ». Tout est parti : rien n'est affiché.
 * Abandons (refus définitif du serveur) : une ligne rouge par envoi, à fermer.
 */
export function EtatReseau({ enLigne, phrase, enAttente, envoiEnCours, persistant = true, abandonnes = [], surReessayer, surOublier, className }: {
  enLigne: boolean;
  phrase: string;
  enAttente: number;
  envoiEnCours?: boolean;
  persistant?: boolean;
  abandonnes?: ElementFile<unknown>[];
  surReessayer?: () => void;
  surOublier?: (cle: string) => void;
  className?: string;
}) {
  if (enLigne && enAttente === 0 && abandonnes.length === 0) return null;
  return (
    <div data-etat-reseau={enLigne ? (enAttente ? "attente" : "ok") : "hors-ligne"} role="status" aria-live="polite" className={cn("space-y-1", className)}>
      {(!enLigne || enAttente > 0) && (
        <div className={cn("flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 text-sm",
          enLigne ? "border-border bg-muted/40 text-foreground" : "border-warning-bord bg-warning-doux text-foreground")}>
          {enLigne ? (envoiEnCours ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" /> : <RefreshCw className="h-5 w-5 shrink-0 text-primary" />)
            : <CloudOff className="h-5 w-5 shrink-0 text-warning" />}
          <p className="min-w-0 flex-1">
            {enLigne
              ? <>{envoiEnCours ? "Envoi en cours" : "En attente d'envoi"}{phrase ? <> : <strong>{phrase}</strong></> : null}.</>
              : <><strong>Hors ligne</strong>{phrase ? <> : <strong>{phrase}</strong> en attente</> : null}. {persistant ? "Rien n'est perdu : tout part au retour du réseau." : "Gardez cette page ouverte : l'appareil ne peut pas garder les envois si elle se ferme."}</>}
          </p>
          {enLigne && !envoiEnCours && surReessayer && (
            <Button type="button" variant="outline" className="h-11 shrink-0" data-etat-reseau-reessayer onClick={surReessayer}>Réessayer</Button>
          )}
        </div>
      )}
      {abandonnes.map((a) => (
        <div key={a.cle} data-etat-reseau-abandon={a.cle} className="flex min-h-12 items-center gap-2 rounded-xl border border-destructive-bord bg-destructive-doux px-3 py-2 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <p className="min-w-0 flex-1 text-destructive">Envoi refusé ({a.genre}) : {a.derniereErreur ?? "erreur inconnue"}</p>
          {surOublier && (
            <Button type="button" variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label="Fermer" onClick={() => surOublier(a.cle)}><X className="h-5 w-5" /></Button>
          )}
        </div>
      ))}
    </div>
  );
}
