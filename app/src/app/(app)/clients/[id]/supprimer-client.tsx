"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { apercuSuppressionClient, deleteClient } from "../actions";

type Apercu = Awaited<ReturnType<typeof apercuSuppressionClient>>;

/**
 * Suppression d'un client avec confirmation qui annonce TOUT ce qui disparaît
 * (cascade de la base), calculé au moment d'ouvrir la fenêtre.
 */
export function SupprimerClient({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [apercu, setApercu] = useState<Apercu>(null);
  const [chargement, setChargement] = useState(false);
  const [pending, start] = useTransition();

  async function ouvrir(o: boolean) {
    setOpen(o);
    if (!o) return;
    setApercu(null);
    setChargement(true);
    try {
      setApercu(await apercuSuppressionClient(clientId));
    } catch {
      toast.error("Impossible de calculer ce que la suppression emporte.");
      setOpen(false);
    } finally {
      setChargement(false);
    }
  }

  function confirmer() {
    start(async () => {
      const res = await deleteClient(clientId);
      if (!res.ok) { toast.error(res.error ?? "Erreur"); return; }
      setOpen(false);
      toast.success("Client supprimé");
      router.push("/clients");
    });
  }

  return (
    <Dialog open={open} onOpenChange={ouvrir}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="text-destructive"><Trash2 className="h-4 w-4" /> Supprimer</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Supprimer {apercu?.nom ?? "ce client"} ?</DialogTitle>
          <DialogDescription>La suppression est définitive. Voici exactement ce qu&apos;elle emporte.</DialogDescription>
        </DialogHeader>

        {chargement || !apercu ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Calcul de ce qui sera supprimé…</p>
        ) : apercu.bloquant ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{apercu.bloquant}</p>
        ) : (
          <div className="space-y-3 text-sm">
            {apercu.supprimes.length ? (
              <div>
                <p className="font-medium text-destructive">Sera supprimé avec le client :</p>
                <ul className="ml-5 mt-1 list-disc">
                  {apercu.supprimes.map((l) => <li key={l.libelle}><span className="font-semibold tabular-nums">{l.n}</span> {l.libelle}</li>)}
                </ul>
              </div>
            ) : (
              <p className="text-muted-foreground">Aucune donnée rattachée : seule la fiche du client sera supprimée.</p>
            )}
            {apercu.detaches.length > 0 && (
              <div>
                <p className="font-medium">Sera conservé :</p>
                <ul className="ml-5 mt-1 list-disc text-muted-foreground">
                  {apercu.detaches.map((l) => <li key={l.libelle}><span className="font-semibold tabular-nums">{l.n}</span> {l.libelle}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
          <Button variant="destructive" onClick={confirmer} disabled={pending || chargement || !apercu || !!apercu.bloquant}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />} Supprimer définitivement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
