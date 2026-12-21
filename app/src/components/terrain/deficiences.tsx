"use client";

/**
 * Lot 6 — déficiences (retouches avant la remise) d'un projet : liste à cocher, ajout rapide (avec photo), compteur
 * « 3 à faire ». `grand` : version téléphone (grosses cibles tactiles). Coche optimiste (retour si le serveur refuse).
 * Quand la dernière est cochée : « Toutes les retouches sont faites : prêt pour l'inspection finale » dans le canal.
 *
 * Lot 5 (L5-03, L5-05) : l'AJOUT passe par la FILE HORS LIGNE (genre « deficience », idClient créé sur l'appareil : un
 * renvoi ne crée jamais une 2e déficience), sa photo suit (jointe à son arrivée). Les ajouts en attente s'affichent
 * en tête de liste (« en attente d'envoi »). Brouillon de la saisie gardé dans le téléphone. Cocher et supprimer
 * restent en ligne (actions serveur).
 */
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, CloudOff, Loader2, Plus, Trash2 } from "lucide-react";
import { cocherDeficienceProjet, supprimerDeficienceProjet } from "@/app/(app)/projets/terrain-actions";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { nouvelIdClient } from "@/lib/hors-ligne/terrain";
import { mettreEnFileTerrain } from "@/components/hors-ligne/use-file-terrain";
import { cleBrouillon, useBrouillon } from "@/components/hors-ligne/use-brouillon";
import { ChoixPhotos, MessageAttente, depuisPhotosLocales, mettrePhotosEnFile, phraseGarde, versPhotosLocales } from "./photos";
import type { ChargeDeficience, PhotoLocale } from "./envois-terrain";
import { confirmer } from "@/components/ui/confirmation";

interface ValeurDeficience { description: string; assigne: string; photo: PhotoLocale[] }

export interface DeficienceVue {
  id: string;
  description: string;
  statut: string;
  note: string | null;
  photoDocumentId: string | null;
  assigne: string | null;
  faitPar: string | null;
  creeParId: string | null;
}

const compteur = (l: DeficienceVue[]) => {
  const n = l.filter((d) => d.statut !== "FAIT").length;
  return !l.length ? "aucune" : n ? `${n} à faire` : "tout est fait";
};

export function Deficiences({ projectId, items, userId, peutSupprimer, equipe = [], grand = false }: {
  projectId: string;
  items: DeficienceVue[];
  userId: string;
  /** Bureau : supprime toutes les déficiences (sinon seulement celles qu'on a notées). */
  peutSupprimer: boolean;
  /** Personnes à qui assigner (facultatif). */
  equipe?: { id: string; name: string }[];
  grand?: boolean;
}) {
  const router = useRouter();
  const [liste, setListe] = useState(items);
  useEffect(() => setListe(items), [items]);
  const [description, setDescription] = useState("");
  const [assigne, setAssigne] = useState("");
  const [photo, setPhoto] = useState<File[]>([]);
  const [ajout, setAjout] = useState(false);
  const [, lancer] = useTransition();
  /** Ajouts mis en file pendant cette visite, pas encore revenus du serveur. */
  const [enAttente, setEnAttente] = useState<{ idClient: string; description: string }[]>([]);

  const valeur = useMemo<ValeurDeficience>(() => ({ description, assigne, photo: versPhotosLocales(photo) }), [description, assigne, photo]);
  const vide = useCallback((v: ValeurDeficience) => !v.description.trim() && !v.photo.length, []);
  const restaurer = useCallback((v: ValeurDeficience) => {
    setDescription(v.description ?? ""); setAssigne(v.assigne ?? ""); setPhoto(depuisPhotosLocales(v.photo));
  }, []);
  const brouillon = useBrouillon(cleBrouillon("deficience", projectId), valeur, restaurer, vide);

  const cocher = (d: DeficienceVue) => {
    const fait = d.statut !== "FAIT";
    setListe((l) => l.map((x) => (x.id === d.id ? { ...x, statut: fait ? "FAIT" : "A_FAIRE" } : x)));
    lancer(async () => {
      const r = await cocherDeficienceProjet(d.id, fait);
      if (!r.ok) { setListe((l) => l.map((x) => (x.id === d.id ? d : x))); toast.error(r.error ?? "Erreur"); return; }
      if ("toutesFaites" in r && r.toutesFaites) toast.success("Toutes les retouches sont faites : prêt pour l'inspection finale.");
      router.refresh();
    });
  };

  const supprimer = async (d: DeficienceVue) => {
    if (!(await confirmer(`Supprimer « ${d.description} » ?`))) return;
    lancer(async () => {
      const r = await supprimerDeficienceProjet(d.id);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setListe((l) => l.filter((x) => x.id !== d.id));
      router.refresh();
    });
  };

  const ajouter = async () => {
    if (ajout || !description.trim()) return;
    setAjout(true);
    try {
      const charge: ChargeDeficience = { projectId, description, assignedToId: assigne || null };
      const idClient = nouvelIdClient();
      const r = await mettreEnFileTerrain({ genre: "deficience", charge, idClient });
      if (r.resultat === "pleine") { toast.error("Le téléphone n'a pas pu garder la retouche (mémoire pleine ?) : rien n'est perdu ici, réessaie."); return; }
      const p = photo.length ? await mettrePhotosEnFile(photo, projectId, { type: "deficience", idClient }) : { gardees: 0, refusees: [] as File[] };
      if (p.refusees.length) toast.error("La photo n'a pas pu être gardée (mémoire pleine ?) : la retouche part sans elle.");
      setEnAttente((l) => [...l, { idClient, description: description.trim() }]);
      setDescription("");
      setPhoto([]);
      await brouillon.effacer();
      if (typeof navigator !== "undefined" && !navigator.onLine) toast.success(phraseGarde("Retouche notée"));
    } finally {
      setAjout(false);
    }
  };

  const tailleCase = grand ? "h-10 w-10" : "h-6 w-6";
  return (
    <div className="space-y-3">
      <p className={cn("font-semibold", grand ? "text-base" : "text-sm")}>
        Retouches avant la remise <span className={cn("ml-1 rounded-full px-2 py-0.5 text-xs", liste.some((d) => d.statut !== "FAIT") ? "bg-warning-doux text-warning" : "bg-muted text-muted-foreground")}>{compteur(liste)}</span>
      </p>
      {brouillon.repris && <p className="rounded-md bg-muted px-3 py-2 text-sm">Brouillon repris : pas encore envoyé.</p>}
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void ajouter(); }}>
        <div className="flex gap-2">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Nouvelle retouche (ex. : joint de céramique à refaire)" className={grand ? "h-14 text-base" : ""} />
          <button type="submit" disabled={ajout || !description.trim()} aria-label="Ajouter" className={cn("flex shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-50", grand ? "h-14 w-14" : "h-9 w-9")}>
            {ajout ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className={grand ? "h-6 w-6" : "h-5 w-5"} />}
          </button>
        </div>
        {(description.trim() || photo.length > 0) && (
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-40 flex-1"><ChoixPhotos fichiers={photo} onChange={setPhoto} multiple={false} grand={grand} libelle="Photo" /></div>
            {equipe.length > 0 && (
              <select value={assigne} onChange={(e) => setAssigne(e.target.value)} className={cn("rounded-md border bg-background px-2", grand ? "h-14 text-base" : "h-10 text-sm")} aria-label="Assigner à">
                <option value="">Personne assignée (facultatif)</option>
                {equipe.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            )}
          </div>
        )}
      </form>
      <MessageAttente genres={["deficience"]} onTousPartis={() => { setEnAttente([]); router.refresh(); }} siHorsLigne={grand} cache={!grand && !enAttente.length} grand={grand} />
      {enAttente.length > 0 && (
        <ul className="divide-y rounded-md border border-dashed" aria-label="Retouches en attente d'envoi">
          {enAttente.map((d) => (
            <li key={d.idClient} className={cn("flex items-center gap-3 text-muted-foreground", grand ? "p-3" : "px-3 py-2")}>
              <CloudOff className={cn("shrink-0", grand ? "h-6 w-6" : "h-4 w-4")} />
              <span className={cn("min-w-0 flex-1", grand ? "text-base" : "text-sm")}>{d.description}</span>
              <span className="shrink-0 text-xs">en attente d&apos;envoi</span>
            </li>
          ))}
        </ul>
      )}
      {liste.length > 0 && (
        <ul className="divide-y rounded-md border">
          {liste.map((d) => {
            const fait = d.statut === "FAIT";
            return (
              <li key={d.id} className={cn("flex items-center gap-3", grand ? "p-3" : "px-3 py-2")}>
                <button type="button" onClick={() => cocher(d)} aria-label={fait ? "Rouvrir" : "Marquer faite"} className={cn("flex shrink-0 items-center justify-center rounded-md border-2", tailleCase, fait ? "border-success bg-success text-white" : "border-muted-foreground/40")}>
                  {fait && <Check className={grand ? "h-6 w-6" : "h-4 w-4"} />}
                </button>
                <button type="button" onClick={() => cocher(d)} className="min-w-0 flex-1 text-left">
                  <span className={cn(grand ? "text-base" : "text-sm", fait && "text-muted-foreground line-through")}>{d.description}</span>
                  {(d.assigne || d.faitPar || d.note) && (
                    <span className="block text-xs text-muted-foreground">{[d.assigne ? `pour ${d.assigne}` : null, fait && d.faitPar ? `faite par ${d.faitPar}` : null, d.note].filter(Boolean).join(" · ")}</span>
                  )}
                </button>
                {d.photoDocumentId && (
                  <a href={`/api/files/${d.photoDocumentId}`} target="_blank" rel="noreferrer" aria-label="Voir la photo" className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/files/${d.photoDocumentId}?w=96`} alt="" className={cn("rounded object-cover", grand ? "h-12 w-12" : "h-8 w-8")} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                  </a>
                )}
                {(peutSupprimer || d.creeParId === userId) && (
                  <button type="button" onClick={() => supprimer(d)} aria-label="Supprimer" className={cn("flex shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive", grand ? "h-12 w-12" : "h-8 w-8")}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
