"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FolderPlus } from "lucide-react";
import { nouveauProjetClient } from "../actions";
import { ETAPES_RETOUR_CLIENT, type EtapeRetourClient } from "@/lib/clients/nouveau-projet";
import { leadStageLabel } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Ancien client, nouveau projet (2026-12-03) : le remet dans le tableau des leads pour une nouvelle soumission.
 * S'il a déjà un lead ouvert, on montre ce lead au lieu du bouton.
 */
export function NouveauProjetClient({ clientId, leadOuvert }: { clientId: string; leadOuvert: { id: string; titre: string; etape: string } | null }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [description, setDescription] = useState("");
  const [etape, setEtape] = useState<EtapeRetourClient>("SOUMISSION_A_FAIRE");
  const [pending, startTransition] = useTransition();

  if (leadOuvert)
    return (
      <p className="text-xs text-muted-foreground">
        Dans le tableau des leads :{" "}
        <Link href={`/leads/${leadOuvert.id}`} className="font-medium text-foreground hover:underline">
          {leadOuvert.titre} ({leadOuvert.etape}) →
        </Link>
      </p>
    );

  function confirmer() {
    startTransition(async () => {
      const r = await nouveauProjetClient(clientId, { description, stage: etape });
      if (!r.ok) {
        toast.error(r.error ?? "Impossible de créer le lead");
        if (r.id) router.push(`/leads/${r.id}`);
        return;
      }
      toast.success("Client remis dans les leads");
      setOuvert(false);
      router.push(`/leads/${r.id}`);
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setOuvert(true)}>
        <FolderPlus className="h-4 w-4" /> Remettre dans les leads (nouvelle soumission)
      </Button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remettre ce client dans les leads</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Un nouveau lead est créé avec ses coordonnées, relié à sa fiche. Sa signature ouvrira un nouveau projet. Rien n&apos;est envoyé au client.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="np-desc">Le projet en quelques mots</Label>
            <Textarea id="np-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex. salle de bain du sous-sol" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-etape">Colonne de départ</Label>
            <select
              id="np-etape"
              value={etape}
              onChange={(e) => setEtape(e.target.value as EtapeRetourClient)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {ETAPES_RETOUR_CLIENT.map((s) => (
                <option key={s} value={s}>{leadStageLabel[s]}</option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOuvert(false)} disabled={pending}>Annuler</Button>
            <Button type="button" onClick={confirmer} disabled={pending}>{pending ? "Création…" : "Remettre dans les leads"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
