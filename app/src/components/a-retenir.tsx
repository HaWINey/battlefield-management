"use client";

/**
 * « À retenir / à surveiller » sur la fiche d'un projet : ajouter un point, le marquer important (danger, à ne surtout
 * pas oublier), le retirer. L'équipe le voit dans son programme et sur « Ma journée ».
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Plus, X } from "lucide-react";
import type { PointARetenir } from "@/lib/projects/a-retenir";
import { ajouterARetenir, modifierARetenir } from "@/app/(app)/projets/retenir-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function ARetenir({ projectId, points, peutModifier }: { projectId: string; points: PointARetenir[]; peutModifier: boolean }) {
  const router = useRouter();
  const [texte, setTexte] = useState("");
  const [important, setImportant] = useState(false);
  const [enCours, demarrer] = useTransition();

  const lancer = (fn: () => Promise<{ ok: boolean; error?: string }>, apres?: () => void) =>
    demarrer(async () => {
      const r = await fn();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      apres?.();
      router.refresh();
    });

  if (!peutModifier && points.length === 0) return null;
  return (
    <div className="mb-6 rounded-lg border bg-card p-4" data-a-retenir>
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <AlertTriangle className="h-4 w-4 text-warning" /> À retenir / à surveiller
        <span className="text-xs font-normal text-muted-foreground">vu par l&apos;équipe dans son programme et sur « Ma journée »</span>
      </p>
      {points.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {points.map((p) => (
            <li key={p.id} className={cn("flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm", p.important ? "border-destructive-bord bg-destructive-doux text-destructive" : "bg-muted/40")}>
              <span className="min-w-0 flex-1">
                {p.important && <strong className="mr-1">Important :</strong>}
                {p.texte}
                {p.par && <span className="ml-2 text-xs opacity-60">{p.par}</span>}
              </span>
              {peutModifier && (
                <>
                  <button type="button" disabled={enCours} className="shrink-0 rounded px-1.5 text-xs underline-offset-2 hover:underline" onClick={() => lancer(() => modifierARetenir(projectId, p.id, { important: !p.important }))}>
                    {p.important ? "Normal" : "Important"}
                  </button>
                  <button type="button" disabled={enCours} aria-label="Retirer" className="shrink-0 rounded p-0.5 hover:bg-black/10" onClick={() => lancer(() => modifierARetenir(projectId, p.id, { retirer: true }))}>
                    <X className="h-4 w-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {peutModifier && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (texte.trim()) lancer(() => ajouterARetenir(projectId, texte, important), () => { setTexte(""); setImportant(false); }); }}>
          <Input value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={300} placeholder="Ex. : chien dans la cour, tuyau de gaz derrière le mur nord…" className="min-w-[14rem] flex-1" />
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="h-4 w-4" checked={important} onChange={(e) => setImportant(e.target.checked)} /> Important</label>
          <Button type="submit" size="sm" disabled={enCours || !texte.trim()}>{enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Ajouter</Button>
        </form>
      )}
    </div>
  );
}
