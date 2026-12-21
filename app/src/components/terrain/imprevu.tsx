"use client";

/**
 * Lot 6 — bouton « Imprévu » : le terrain décrit (photo, impact en jours), le bureau chiffre. Crée un avenant BROUILLON,
 * une tâche « Chiffrer et faire approuver l'avenant » au responsable et un message dans le canal du chantier (sans
 * montant). Le champ « montant avant taxes » n'apparaît qu'aux rôles des finances. Rien n'est envoyé au client.
 *
 * Lot 5 (L5-03, L5-05) : l'imprévu passe par la FILE HORS LIGNE (genre « imprevu », idClient créé sur l'appareil : un
 * renvoi ne crée jamais un 2e avenant), sa photo suit (jointe à son arrivée). Brouillon gardé dans le téléphone.
 */
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { nouvelIdClient } from "@/lib/hors-ligne/terrain";
import { mettreEnFileTerrain } from "@/components/hors-ligne/use-file-terrain";
import { cleBrouillon, useBrouillon } from "@/components/hors-ligne/use-brouillon";
import { ChoixPhotos, MessageAttente, depuisPhotosLocales, mettrePhotosEnFile, phraseGarde, versPhotosLocales } from "./photos";
import type { ChargeImprevu, PhotoLocale } from "./envois-terrain";

interface ValeurImprevu { description: string; jours: string; montant: string; photo: PhotoLocale[] }

export function Imprevu({ projectId, peutChiffrer, grand = false }: { projectId: string; peutChiffrer: boolean; grand?: boolean }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [description, setDescription] = useState("");
  const [jours, setJours] = useState("");
  const [montant, setMontant] = useState("");
  const [photo, setPhoto] = useState<File[]>([]);
  const [enCours, setEnCours] = useState(false);

  const valeur = useMemo<ValeurImprevu>(() => ({ description, jours, montant, photo: versPhotosLocales(photo) }), [description, jours, montant, photo]);
  const vide = useCallback((v: ValeurImprevu) => !v.description.trim() && !v.jours.trim() && !v.montant.trim() && !v.photo.length, []);
  const restaurer = useCallback((v: ValeurImprevu) => {
    setDescription(v.description ?? ""); setJours(v.jours ?? ""); setMontant(v.montant ?? ""); setPhoto(depuisPhotosLocales(v.photo));
  }, []);
  const brouillon = useBrouillon(cleBrouillon("imprevu", projectId), valeur, restaurer, vide);

  const envoyer = async () => {
    if (enCours) return;
    if (!description.trim()) { toast.error("Décris l'imprévu."); return; }
    setEnCours(true);
    try {
      const m = peutChiffrer && montant.trim() ? Number(montant.replace(/\s/g, "").replace(",", ".")) : null;
      const j = jours.trim() ? Number(jours) : 0;
      const charge: ChargeImprevu = { projectId, description, impactJours: Number.isFinite(j) ? j : 0, montant: m != null && Number.isFinite(m) ? m : null };
      const idClient = nouvelIdClient();
      const r = await mettreEnFileTerrain({ genre: "imprevu", charge, idClient });
      if (r.resultat === "pleine") { toast.error("Le téléphone n'a pas pu garder l'imprévu (mémoire pleine ?) : rien n'est perdu ici, réessaie."); return; }
      const p = photo.length ? await mettrePhotosEnFile(photo, projectId, { type: "imprevu", idClient }) : { gardees: 0, refusees: [] as File[] };
      if (p.refusees.length) toast.error("La photo n'a pas pu être gardée (mémoire pleine ?) : l'imprévu part sans elle.");
      toast.success(phraseGarde("Imprévu noté, le bureau va le chiffrer"));
      setDescription(""); setJours(""); setMontant(""); setPhoto([]);
      await brouillon.effacer();
      setOuvert(false);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogTrigger asChild>
          <button type="button" className={cn("inline-flex items-center justify-center gap-2 rounded-md border border-warning font-medium text-warning hover:bg-warning-doux", grand ? "min-h-14 w-full text-base" : "h-9 px-3 text-sm")}>
            <AlertTriangle className={grand ? "h-5 w-5" : "h-4 w-4"} /> Imprévu{brouillon.repris ? " (brouillon)" : ""}
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Signaler un imprévu</DialogTitle>
            <DialogDescription>Le bureau chiffre l&apos;avenant et le fait approuver par le client avant qu&apos;on continue ces travaux.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void envoyer(); }}>
            {brouillon.repris && <p className="rounded-md bg-muted px-3 py-2 text-sm">Brouillon repris : pas encore envoyé.</p>}
            <label className="block text-sm font-medium">
              Ce qui est imprévu
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} required className="mt-1 text-base" placeholder="Ex. : pourriture sous le plancher, solive à remplacer" />
            </label>
            <label className="block text-sm font-medium">
              Jours de plus (environ)
              <Input type="number" inputMode="numeric" min="0" max="365" value={jours} onChange={(e) => setJours(e.target.value)} className="mt-1 h-12 w-32 text-base" placeholder="0" />
            </label>
            {peutChiffrer && (
              <label className="block text-sm font-medium">
                Montant avant taxes <span className="font-normal text-muted-foreground">(facultatif : se chiffre aussi plus tard)</span>
                <Input inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} className="mt-1 h-12 w-44 text-base" placeholder="0,00" />
              </label>
            )}
            <ChoixPhotos fichiers={photo} onChange={setPhoto} multiple={false} grand={grand} libelle="Photo" />
            <button type="submit" disabled={enCours} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground disabled:opacity-60">
              {enCours && <Loader2 className="h-4 w-4 animate-spin" />} Signaler
            </button>
          </form>
        </DialogContent>
      </Dialog>
      <MessageAttente genres={["imprevu"]} onTousPartis={() => router.refresh()} siHorsLigne={false} cache={!grand} />
    </>
  );
}
