"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GENRES_RDV, type GenreRdv } from "@/lib/leads/rdv-types";
import { creneauxRdvLead } from "./actions";
const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export interface RdvChoisi {
  /** Début du RDV, heure de Québec sans fuseau (« 2026-12-18T14:00 ») : le serveur la lit en heure de Québec. */
  quand: string;
  type: string;
  endroit: string | null;
  envoyerConfirmation: boolean;
}

/**
 * Fenêtre ouverte quand un lead passe à « RDV booké » sans rendez-vous à venir (2026-11-25) : la date et l'heure
 * sont obligatoires, le RDV est mis à l'horaire (planification, rappels) en même temps que l'étape change.
 * L4-02 : avec `leadId`, les 6 prochains créneaux libres sont proposés (un toucher les choisit) ; « Autre heure » =
 * le champ date et heure. `titre` / `genreDefaut` / `action` servent aux autres fenêtres de la fiche (résultat de
 * l'appel, visite à planifier, reporter).
 */
export function ChoixRdv({ ouvert, nom, hasEmail = false, defaultEndroit = "", leadId, titre = "RDV booké", genreDefaut = GENRES_RDV[0], action = "Mettre à l'horaire", onConfirmer, onAnnuler }: {
  ouvert: boolean;
  nom?: string;
  hasEmail?: boolean;
  defaultEndroit?: string;
  leadId?: string;
  titre?: string;
  genreDefaut?: GenreRdv;
  action?: string;
  onConfirmer: (rdv: RdvChoisi) => void;
  onAnnuler: () => void;
}) {
  const [quand, setQuand] = useState("");
  const [genre, setGenre] = useState<GenreRdv>(genreDefaut);
  const [endroit, setEndroit] = useState(defaultEndroit);
  // Même défaut que le dialogue de la fiche (L2A-13) : confirmation cochée quand le client a un courriel.
  const [confirmer, setConfirmer] = useState(hasEmail);
  const [creneaux, setCreneaux] = useState<{ quand: string; libelle: string }[] | null>(null);
  useEffect(() => {
    if (ouvert) {
      setQuand("");
      setGenre(genreDefaut);
      setEndroit(defaultEndroit);
      setConfirmer(hasEmail);
    }
  }, [ouvert, defaultEndroit, hasEmail, genreDefaut]);
  // Créneaux libres du genre choisi (au mieux : sans eux, le champ date et heure reste).
  useEffect(() => {
    if (!ouvert || !leadId) return;
    let actif = true;
    setCreneaux(null);
    creneauxRdvLead(leadId, genre)
      .then((r) => actif && setCreneaux(r.ok ? r.creneaux ?? [] : []))
      .catch(() => actif && setCreneaux([]));
    return () => {
      actif = false;
    };
  }, [ouvert, leadId, genre]);

  const date = quand ? new Date(quand) : null;
  const valide = !!date && !Number.isNaN(date.getTime()) && date.getTime() > Date.now() - 12 * 3600_000;

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onAnnuler()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titre}{nom ? ` · ${nom}` : ""}</DialogTitle>
          <DialogDescription>Quand est le rendez-vous (heure de Québec) ? Il est mis à l&apos;horaire avec les rappels habituels.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {leadId && (
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Créneaux libres</p>
              {creneaux === null ? (
                <p className="text-xs text-muted-foreground">Recherche des créneaux…</p>
              ) : creneaux.length === 0 ? (
                <p className="text-xs text-muted-foreground">Aucun créneau libre trouvé : entre l&apos;heure plus bas.</p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {creneaux.map((c) => (
                    <Button key={c.quand} type="button" variant={quand === c.quand ? "default" : "outline"} className="h-12 justify-start" onClick={() => setQuand(c.quand)}>
                      {c.libelle}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="rdv-passage-quand">{leadId ? "Autre heure" : "Date et heure"}</Label>
            <Input id="rdv-passage-quand" type="datetime-local" value={quand} onChange={(e) => setQuand(e.target.value)} />
            {quand && !valide && <p className="text-xs text-destructive">Cette date est déjà passée.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rdv-passage-genre">Genre de rendez-vous</Label>
            <select id="rdv-passage-genre" className={selectCls} value={genre} onChange={(e) => setGenre(e.target.value as GenreRdv)}>
              {GENRES_RDV.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rdv-passage-endroit">Endroit</Label>
            <Input id="rdv-passage-endroit" value={endroit} onChange={(e) => setEndroit(e.target.value)} placeholder="Adresse du rendez-vous" />
          </div>
          {hasEmail && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm transition-colors hover:bg-muted/40">
              <input type="checkbox" checked={confirmer} onChange={(e) => setConfirmer(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
              <span className="font-medium">Envoyer une confirmation par courriel au client</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onAnnuler}>Annuler</Button>
          <Button
            type="button"
            disabled={!valide}
            onClick={() => date && onConfirmer({ quand, type: genre, endroit: endroit.trim() || null, envoyerConfirmation: hasEmail && confirmer })}
          >
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
