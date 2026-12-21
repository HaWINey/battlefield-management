"use client";

import { useEffect, useRef } from "react";
import { Check, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { libelleChangements } from "@/lib/reglages/modifications";
import { libelleSection, useMagasinReglages } from "./magasin";

/**
 * Barre collée au bas des Réglages : « N changements non enregistrés — Enregistrer tout / Annuler », détail par
 * section, puis résultat de chaque section (✓ ou erreur). Rien quand il n'y a ni changement ni erreur.
 */
export function BarreModifications() {
  const m = useMagasinReglages();
  if (!m) return null;
  const sections = Object.entries(m.compte.parSection);
  const erreurs = Object.entries(m.resultats).filter(([, r]) => !r.ok) as [string, { ok: false; error: string }][];
  const reussies = Object.entries(m.resultats).filter(([id, r]) => r.ok && !m.compte.parSection[id]).map(([id]) => id);
  if (sections.length === 0 && erreurs.length === 0) return null;

  return (
    <div role="region" aria-label="Changements non enregistrés" className="shrink-0 border-t bg-background/95 px-4 py-3 shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.15)] backdrop-blur md:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1 text-sm" aria-live="polite">
          {sections.length > 0 && (
            <p className="font-medium">
              {libelleChangements(m.compte.total)}
              <span className="font-normal text-muted-foreground">
                {" — "}
                {sections.map(([id, n]) => `${libelleSection(id)} (${n})`).join(", ")}
              </span>
            </p>
          )}
          {reussies.length > 0 && (
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <Check className="h-4 w-4 text-success" aria-hidden />
              Enregistré : {reussies.map(libelleSection).join(", ")}
            </p>
          )}
          {erreurs.map(([id, r]) => (
            <p key={id} className="flex items-start gap-1.5 text-destructive">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{libelleSection(id)} : {r.error}</span>
            </p>
          ))}
        </div>
        {sections.length > 0 && (
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={m.enCours} onClick={() => m.annuler()}>Annuler</Button>
            <Button type="button" size="sm" disabled={m.enCours} onClick={() => void m.enregistrerTout()}>
              {m.enCours ? "Enregistrement…" : "Enregistrer tout"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Fermeture demandée avec des changements : « Enregistrer / Abandonner / Continuer ». Rendue DANS la fenêtre
 * (le piège à focus du dialogue la contient) ; Échap = Continuer (géré par la fenêtre).
 */
export function ConfirmationFermeture({ onEnregistrer, onAbandonner, onContinuer }: { onEnregistrer: () => void; onAbandonner: () => void; onContinuer: () => void }) {
  const m = useMagasinReglages();
  const premier = useRef<HTMLButtonElement>(null);
  useEffect(() => { premier.current?.focus(); }, []);
  if (!m) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={onContinuer}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reglages-confirmer-titre"
        aria-describedby="reglages-confirmer-texte"
        className="w-full max-w-md space-y-4 rounded-xl border bg-background p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1">
          <h2 id="reglages-confirmer-titre" className="text-base font-semibold">Enregistrer les changements ?</h2>
          <p id="reglages-confirmer-texte" className="text-sm text-muted-foreground">
            {libelleChangements(m.compte.total)} ({Object.keys(m.compte.parSection).map(libelleSection).join(", ")}).
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onContinuer}>Continuer</Button>
          <Button type="button" variant="outline" disabled={m.enCours} onClick={onAbandonner}>Abandonner</Button>
          <Button ref={premier} type="button" disabled={m.enCours} onClick={onEnregistrer}>{m.enCours ? "Enregistrement…" : "Enregistrer"}</Button>
        </div>
      </div>
    </div>
  );
}
