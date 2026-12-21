"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { updateLeadRdv } from "../actions";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";
import { GENRES_RDV, genreRdvDe, type GenreRdv } from "@/lib/leads/rdv-types";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** « AAAA-MM-JJTHH:MM » en HEURE DE QUÉBEC (été comme hiver), quel que soit le fuseau du navigateur. */
function versChampQuebec(d: Date | null): string {
  if (!d) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function AjouterRdvDialog({
  leadId,
  currentRdvAt,
  currentRdvType,
  hasEmail,
  defaultEndroit = "",
  signature = "Exemple",
}: {
  leadId: string;
  currentRdvAt: Date | null;
  currentRdvType: string | null;
  hasEmail: boolean;
  defaultEndroit?: string;
  /** Signature des communications de l'organisation (Exemple : « Exemple »). */
  signature?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [quand, setQuand] = useState(versChampQuebec(currentRdvAt));
  const [genre, setGenre] = useState<GenreRdv>(genreRdvDe(currentRdvType));
  const [endroit, setEndroit] = useState(defaultEndroit);
  const [confirmer, setConfirmer] = useState(hasEmail);

  function enregistrer() {
    if (!quand) { toast.error("Choisissez la date et l'heure."); return; }
    start(async () => {
      // Heure de Québec sans fuseau : le serveur la lit en heure de Québec (L2A-13).
      const res = (await updateLeadRdv(leadId, quand, {
        type: genre,
        endroit: endroit || null,
        envoyerConfirmation: hasEmail && confirmer,
      })) as { ok: boolean; error?: string; confirmationEnvoyee?: boolean; avertissements?: string[] };
      if (res.ok) {
        if (confirmer && res.confirmationEnvoyee) toast.success("RDV enregistré — confirmation envoyée par courriel.");
        else if (confirmer && hasEmail && !res.confirmationEnvoyee) toast.success("RDV enregistré (courriel de confirmation non envoyé).");
        else toast.success("RDV enregistré.");
        // Hors horaire ou en même temps qu'un autre RDV : le RDV est pris, mais on le dit.
        for (const a of res.avertissements ?? []) toast.warning(a);
        setOpen(false);
        router.refresh();
      } else toast.error(res.error ?? "Erreur");
    });
  }

  async function effacer() {
    // Un clic annulait le RDV sans rien demander (visite du 1er déc. de Mélanie Essai, 2026-11-26) : on confirme d'abord.
    const quandTexte = currentRdvAt
      ? new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).format(currentRdvAt)
      : null;
    if (!(await demanderConfirmation(`Annuler le rendez-vous${quandTexte ? ` du ${quandTexte}` : ""} ?\n\nIl sera retiré de l'horaire et de Google Agenda, et les rappels au client seront annulés.`))) return;
    start(async () => {
      const res = await updateLeadRdv(leadId, null);
      if (res.ok) { toast.success("RDV annulé"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  const label = currentRdvAt
    ? new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).format(currentRdvAt)
    : null;

  return (
    <div>
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Rendez-vous</p>
      <div className="flex flex-wrap items-center gap-2">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline">
              <CalendarPlus className="h-4 w-4" /> {currentRdvAt ? "Modifier le rendez-vous" : "Ajouter un rendez-vous"}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{currentRdvAt ? "Modifier le rendez-vous" : "Ajouter un rendez-vous"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="rdv-quand">Date et heure (heure de Québec)</Label>
                <Input id="rdv-quand" type="datetime-local" value={quand} onChange={(e) => setQuand(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rdv-genre">Genre de rendez-vous</Label>
                <select id="rdv-genre" className={selectCls} value={genre} onChange={(e) => setGenre(e.target.value as GenreRdv)}>
                  {GENRES_RDV.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rdv-endroit">Endroit</Label>
                <Input id="rdv-endroit" value={endroit} onChange={(e) => setEndroit(e.target.value)} placeholder="Adresse du rendez-vous" />
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm transition-colors hover:bg-muted/40">
                <input
                  type="checkbox"
                  checked={confirmer}
                  disabled={!hasEmail}
                  onChange={(e) => setConfirmer(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <span>
                  <span className="font-medium">Envoyer une confirmation par courriel</span>
                  <span className="block text-xs text-muted-foreground">
                    {hasEmail
                      ? `Courriel de confirmation au client (date, heure, genre) — signé ${signature}, sans prix.`
                      : "Aucun courriel au dossier pour ce lead."}
                  </span>
                </span>
              </label>
            </div>
            <DialogFooter>
              <Button onClick={enregistrer} disabled={pending || !quand}>
                {pending ? "Enregistrement…" : "Enregistrer le rendez-vous"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {currentRdvAt && (
          <>
            <span className="text-sm text-muted-foreground">
              {label}{currentRdvType ? ` · ${currentRdvType}` : ""}
            </span>
            <button onClick={effacer} disabled={pending} title="Effacer le RDV" className="text-muted-foreground transition-colors hover:text-destructive">
              <X className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
