"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Encadre } from "@/components/ui/encadre";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SEUIL_LISTE_CHERCHABLE } from "@/lib/projects/fusion-apercu";
import { changerProjetDevis } from "../changer-projet-actions";

/**
 * « Changer de projet » d'une soumission signée (devis.changerProjet) : vers un autre projet du MÊME client. Le contenu
 * signé ne change pas ; refus du moteur (soumission du plan de démarrage, factures comptabilisées…) affiché tel quel.
 * Rien n'est envoyé au client.
 */
export function ChangerProjetDevis({ quoteId, numero, projetActuel, projets }: { quoteId: string; numero: string; projetActuel: string; projets: { id: string; nom: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [cible, setCible] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function deplacer() {
    if (!cible) return;
    setErreur(null);
    start(async () => {
      const r = await changerProjetDevis(quoteId, cible);
      if (!r.ok) { setErreur(r.error ?? "Erreur"); return; }
      setOpen(false);
      toast.success(`${r.numero} rattachée à « ${r.nomProjet} »`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setErreur(null); setCible(""); } }}>
      <DialogTrigger asChild>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs"><ArrowRightLeft className="h-3 w-3" /> Changer de projet</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Changer le projet de {numero}</DialogTitle>
          <DialogDescription>
            Projet actuel : « {projetActuel} ». La soumission signée (montants, contrat, PDF, lien de signature) ne change pas ; ses factures non comptabilisées, avenants, demandes de service et éléments de plan ajoutés la suivent. Rien n&apos;est envoyé au client.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {projets.length === 0 ? (
            <p className="text-muted-foreground">Ce client n&apos;a pas d&apos;autre projet. Pour regrouper deux projets, utilisez « Fusionner avec un autre projet… » sur la fiche du projet.</p>
          ) : projets.length > SEUIL_LISTE_CHERCHABLE ? (
            <ListeCherchable aria-label="Nouveau projet" value={cible} onChange={setCible} disabled={pending} placeholder="— Choisir un projet —" options={projets.map((p) => ({ valeur: p.id, libelle: p.nom }))} />
          ) : (
            <select aria-label="Nouveau projet" className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm" value={cible} disabled={pending} onChange={(e) => setCible(e.target.value)}>
              <option value="">— Choisir un projet —</option>
              {projets.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
          )}
          {erreur && <Encadre ton="destructive" annonce titre="Changement refusé">{erreur}</Encadre>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
          <Button onClick={deplacer} disabled={pending || !cible}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />} Déplacer la soumission
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
