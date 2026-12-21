"use client";

import { useCallback, useEffect, useRef } from "react";
import { Battery, Bluetooth, BluetoothOff, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MesureRecue } from "@/lib/reekon/connexion";
import type { MesureReekon } from "@/lib/reekon/protocole";
import { LIBELLES_ETAT, texteLame } from "./affichage";
import { useOutilReekon } from "./use-outil-reekon";

/**
 * Bandeau du croquis pour le Bluetooth direct : état, Brancher / Rebrancher, pile, lame en direct.
 * - `surMesure` : chaque mesure ENREGISTRÉE EN DIRECT (à poser sur la cible en cours).
 * - `surMemoire` : les mesures de la MÉMOIRE de l'outil, en un lot à la fin de chaque synchro (boîte de réception :
 *   jamais sur la cible en cours).
 * Ne journalise rien lui-même.
 */
export function PanneauDirect({ surMesure, surMemoire, suivreLame = true, className }: {
  surMesure: (m: MesureReekon, r: MesureRecue) => void;
  surMemoire?: (m: MesureRecue[]) => void;
  /** Faux = ne pas interroger la lame (économise la pile de l'outil). */
  suivreLame?: boolean;
  className?: string;
}) {
  const memoire = useRef<MesureRecue[]>([]);
  const rappelMemoire = useRef(surMemoire);
  rappelMemoire.current = surMemoire;
  const vider = useCallback(() => {
    if (!memoire.current.length) return;
    const lot = memoire.current;
    memoire.current = [];
    rappelMemoire.current?.(lot);
  }, []);

  const { outil, etat, infos, pile, lame, disponible, branche } = useOutilReekon({
    suivreLame,
    surMesure: (r) => {
      if (r.enDirect) surMesure(r.mesure, r);
      else memoire.current.push(r);
    },
  });

  // Fin de synchro (ou coupure) : le lot de la mémoire part vers la boîte de réception.
  useEffect(() => { if (etat.etat !== "synchro") vider(); }, [etat.etat, vider]);
  // Démontage : ne rien perdre.
  useEffect(() => () => vider(), [vider]);

  const enCours = etat.etat === "recherche" || etat.etat === "connexion" || etat.etat === "synchro";

  return (
    <div data-panneau-direct={etat.etat} className={cn("flex min-h-14 flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5", branche ? "border-success-bord bg-success-doux" : etat.etat === "erreur" ? "border-destructive-bord bg-destructive-doux" : "bg-background", className)}>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {enCours ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : branche ? <Bluetooth className="h-5 w-5 shrink-0 text-success" /> : <BluetoothOff className="h-5 w-5 shrink-0 text-muted-foreground" />}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{infos?.nom ?? "Ruban direct"} · {LIBELLES_ETAT[etat.etat]}</p>
          {etat.message && <p className="truncate text-xs text-muted-foreground" title={etat.message}>{etat.message}</p>}
        </div>
      </div>
      {branche && suivreLame && (
        <p data-panneau-lame className="text-2xl font-bold tabular-nums">{texteLame(lame)}</p>
      )}
      {pile !== null && (
        <span className={cn("flex items-center gap-1 text-sm tabular-nums", pile <= 15 ? "text-destructive" : pile <= 30 ? "text-warning" : "text-muted-foreground")}><Battery className="h-4 w-4" /> {pile} %</span>
      )}
      {!branche && disponible && (
        <Button type="button" className="h-14 text-base" data-panneau-brancher disabled={enCours || !outil}
          onClick={() => void (infos ? outil?.rebrancher() : outil?.brancher())}>
          {infos ? <><RefreshCw className="h-5 w-5" /> Rebrancher</> : <><Bluetooth className="h-5 w-5" /> Brancher</>}
        </Button>
      )}
      {!disponible && <span className="text-xs text-muted-foreground">Bluetooth web absent (iPhone / iPad : mode clavier)</span>}
    </div>
  );
}
