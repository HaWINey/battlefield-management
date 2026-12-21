"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deleteProject } from "../actions";
import { archiverProjets } from "../lot-actions";

export interface LigneApercu {
  n: number;
  libelle: string;
}

/**
 * Suppression d'un projet depuis sa fiche (L1-07) : mêmes garde-fous que la liste. Projet sans historique (aucune facture,
 * heure, facture fournisseur, dépense, soumission / avenant / contrat signé) → fenêtre « voici ce qui disparaît » ;
 * sinon → « Archiver » à la place (rien n'est perdu). Le serveur refait le contrôle (deleteProject).
 */
export function SupprimerProjet({
  projectId,
  nom,
  supprimable,
  raison,
  archive,
  supprimes,
  conserves,
}: {
  projectId: string;
  nom: string;
  supprimable: boolean;
  raison: string | null;
  archive: boolean;
  supprimes: LigneApercu[];
  conserves: LigneApercu[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  // Projet engagé déjà archivé : rien à proposer ici (la liste des projets permet de le restaurer).
  if (!supprimable && archive) return null;

  function supprimer() {
    start(async () => {
      const res = await deleteProject(projectId);
      if (!res.ok) { toast.error(res.error ?? "Erreur"); return; }
      setOpen(false);
      toast.success("Projet supprimé");
      router.push("/projets");
    });
  }

  function archiver() {
    start(async () => {
      const res = (await archiverProjets([projectId], true)) as { ok: boolean; error?: string };
      if (!res.ok) { toast.error(res.error ?? "Erreur"); return; }
      setOpen(false);
      toast.success("Projet archivé");
      router.refresh();
    });
  }

  if (!supprimable) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm"><Archive className="h-4 w-4" /> Archiver</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archiver « {nom} » ?</DialogTitle>
            <DialogDescription>Ce projet ne peut pas être supprimé. L&apos;archiver le retire de la liste des projets ; rien n&apos;est perdu et il peut être restauré.</DialogDescription>
          </DialogHeader>
          {raison && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{raison}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
            <Button onClick={archiver} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />} Archiver
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="text-destructive"><Trash2 className="h-4 w-4" /> Supprimer</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Supprimer « {nom} » ?</DialogTitle>
          <DialogDescription>La suppression est définitive. Voici exactement ce qu&apos;elle emporte.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {supprimes.length ? (
            <div>
              <p className="font-medium text-destructive">Sera supprimé avec le projet :</p>
              <ul className="ml-5 mt-1 list-disc">
                {supprimes.map((l) => <li key={l.libelle}><span className="font-semibold tabular-nums">{l.n}</span> {l.libelle}</li>)}
              </ul>
            </div>
          ) : (
            <p className="text-muted-foreground">Aucune donnée rattachée : seule la fiche du projet sera supprimée.</p>
          )}
          {conserves.length > 0 && (
            <div>
              <p className="font-medium">Sera conservé :</p>
              <ul className="ml-5 mt-1 list-disc text-muted-foreground">
                {conserves.map((l) => <li key={l.libelle}><span className="font-semibold tabular-nums">{l.n}</span> {l.libelle}</li>)}
              </ul>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
          <Button variant="destructive" onClick={supprimer} disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />} Supprimer définitivement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
