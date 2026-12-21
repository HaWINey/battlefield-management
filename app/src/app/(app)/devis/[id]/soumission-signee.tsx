"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, Pencil } from "lucide-react";
import { annulerSoumissionSignee, modifierNotesDevis } from "../actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Lot 1 (L1-03) : soumission SIGNÉE, gelée. Deux gestes seulement : annuler la soumission signée (client qui se désiste,
 * SUPERADMIN, motif obligatoire, audité ; la signature, le PDF et le contrat restent) et modifier les notes internes.
 */
export function AnnulerSigneeButton({ quoteId, numero }: { quoteId: string; numero: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [motif, setMotif] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirmer() {
    setErreur(null);
    if (motif.trim().length < 3) { setErreur("Inscrivez le motif de l'annulation."); return; }
    startTransition(async () => {
      const res = await annulerSoumissionSignee(quoteId, motif);
      if (!res.ok) { setErreur(res.error ?? "Erreur"); return; }
      toast.success(`${numero} annulée (passée à « Refusée »)`);
      setOuvert(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="gap-2 text-destructive" onClick={() => { setMotif(""); setErreur(null); setOuvert(true); }} data-annuler-signee>
        <Ban className="h-4 w-4" /> Annuler la soumission signée…
      </Button>
      <Dialog open={ouvert} onOpenChange={(o) => { if (!pending) setOuvert(o); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Annuler la soumission signée {numero} ?</DialogTitle>
            <DialogDescription>
              Pour un client qui se désiste après avoir signé. La soumission passe à « Refusée » : ses relances s&apos;arrêtent, le lead
              est marqué perdu s&apos;il n&apos;a pas d&apos;autre soumission, la commission porte-à-porte est annulée. La signature, le PDF
              signé et le contrat restent au dossier. Le motif reste interne (jamais montré au client).
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Motif de l'annulation"
            value={motif}
            maxLength={500}
            autoFocus
            rows={3}
            placeholder="ex. Le client annule les travaux (appel du 16 décembre)"
            onChange={(e) => setMotif(e.target.value)}
          />
          {erreur && <p className="text-sm font-medium text-destructive">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOuvert(false)}>Garder signée</Button>
            <Button type="button" variant="destructive" disabled={pending} onClick={confirmer}>
              {pending ? "Annulation…" : "Annuler la soumission"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NotesDevisSignee({ quoteId, notes }: { quoteId: string; notes: string | null }) {
  const router = useRouter();
  const [edition, setEdition] = useState(false);
  const [valeur, setValeur] = useState(notes ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function enregistrer() {
    setErreur(null);
    startTransition(async () => {
      const res = await modifierNotesDevis(quoteId, valeur);
      if (!res.ok) { setErreur(res.error ?? "Erreur"); return; }
      toast.success("Notes enregistrées");
      setEdition(false);
      router.refresh();
    });
  }

  if (!edition) {
    return (
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => { setValeur(notes ?? ""); setEdition(true); }} data-notes-signee>
        <Pencil className="h-3.5 w-3.5" /> {notes ? "Modifier les notes internes" : "Ajouter des notes internes"}
      </Button>
    );
  }

  return (
    <div className="space-y-2" data-notes-signee>
      <Textarea aria-label="Notes internes du devis" value={valeur} rows={4} maxLength={5000} autoFocus onChange={(e) => setValeur(e.target.value)} />
      {erreur && <p className="text-sm font-medium text-destructive">{erreur}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={enregistrer}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEdition(false)}>Annuler</Button>
      </div>
    </div>
  );
}
