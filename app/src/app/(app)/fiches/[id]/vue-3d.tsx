"use client";

/**
 * Vue 3D d'une fiche — chargée À LA DEMANDE (next/dynamic, voir vue-3d-carte.tsx) :
 * three.js n'est téléchargé que lorsque l'utilisateur ouvre la vue 3D.
 *
 * Aucune géométrie ici : on dessine les boîtes de `construireScene3d`, qui part
 * du même `calculerPlan` que le plan 2D. Rendu à la demande (pas de boucle
 * d'animation) : on ne redessine que si la caméra ou la scène change.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Moteur, type Mode } from "./moteur-3d";
import { AlertTriangle, Eye, Home, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { calculerPlan } from "@/lib/fiches/geometrie";
import { construireScene3d } from "@/lib/fiches/scene-3d";
import { FINIS, FINIS_DEFAUT, LIBELLE_CATEGORIE_FINI, type CategorieFini, type ChoixFinis, type Fini } from "@/lib/fiches/finis";
import type { FicheSaisie } from "@/lib/fiches/types";
import { mmEnTexte, type UniteAffichage } from "@/lib/fiches/unites";

export default function Vue3d({
  fiche,
  unite,
  mursRetires,
  elementsProposes,
  finis: finisImposes,
  noteFinis,
}: {
  fiche: FicheSaisie;
  unite: UniteAffichage;
  /** Variante : murs retirés, omis de la vue. */
  mursRetires?: ReadonlySet<string>;
  /** Variante : éléments proposés, arêtes dans le style « proposé ». */
  elementsProposes?: ReadonlySet<string>;
  /** Variante : finis enregistrés, choisis dans la carte « Variante » (un seul endroit) → pas de menus ici.
   *  Absent (Pièce) = menus locaux, non enregistrés, comme avant. */
  finis?: ChoixFinis;
  /** Remplace la phrase sur les finis sous la vue (ex. page Comparer, en lecture seule). */
  noteFinis?: string;
}) {
  const hoteRef = useRef<HTMLDivElement>(null);
  const moteurRef = useRef<Moteur | null>(null);
  const [mode, setMode] = useState<Mode>("ensemble");
  const [finisLocaux, setFinisLocaux] = useState<ChoixFinis>(FINIS_DEFAUT);
  const finis = finisImposes ?? finisLocaux;
  const setFinis = setFinisLocaux;
  const [erreur, setErreur] = useState<string | null>(null);
  const premierCadrage = useRef(true);
  // Une seule source de vérité : la même géométrie que le plan 2D.
  const sc = useMemo(() => construireScene3d(fiche, calculerPlan(fiche), unite, { mursRetires, elementsProposes }), [fiche, unite, mursRetires, elementsProposes]);

  useEffect(() => {
    try {
      moteurRef.current = new Moteur(hoteRef.current!);
    } catch {
      setErreur("La 3D n'est pas disponible sur cet appareil (WebGL désactivé).");
    }
    return () => { moteurRef.current?.detruire(); moteurRef.current = null; };
  }, []);

  useEffect(() => {
    const m = moteurRef.current;
    if (!m) return;
    m.reconstruire(sc, finis);
    if (premierCadrage.current) { m.cadrer("ensemble"); premierCadrage.current = false; }
  }, [sc, finis]);

  const changerMode = (nouveau: Mode) => { setMode(nouveau); moteurRef.current?.cadrer(nouveau); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant={mode === "ensemble" ? "default" : "outline"} onClick={() => changerMode("ensemble")}>
          <Home className="h-4 w-4" /> Vue d&apos;ensemble
        </Button>
        <Button type="button" size="sm" variant={mode === "interieur" ? "default" : "outline"} onClick={() => changerMode("interieur")}>
          <Eye className="h-4 w-4" /> Vue intérieure
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => changerMode("ensemble")} title="Revenir à la vue par défaut">
          <RotateCcw className="h-4 w-4" /> Réinitialiser
        </Button>
      </div>

      <div className="relative">
        <div ref={hoteRef} className="h-[420px] w-full overflow-hidden rounded-md border sm:h-[480px]" />
        {erreur && <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted-foreground">{erreur}</p>}
        {/* Hauteur supposée : écrite SUR la vue, impossible à manquer. */}
        {sc.plafond.suppose && (
          <span className="pointer-events-none absolute left-2 top-2 rounded border border-dashed border-warning bg-warning-doux/95 px-2 py-0.5 text-xs font-medium text-warning">
            Plafond ~{mmEnTexte(sc.plafond.mm, unite)} — supposé, non mesuré
          </span>
        )}
        <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-background/80 px-2 py-0.5 text-2xs text-muted-foreground">
          {mode === "ensemble" ? "Glisser : pivoter · molette/pincer : zoom" : "Glisser : regarder autour"}
        </span>
      </div>

      {!finisImposes && <div className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(FINIS) as CategorieFini[]).map((cat) => (
          <label key={cat} className="space-y-1 text-xs text-muted-foreground">
            {LIBELLE_CATEGORIE_FINI[cat]}
            <select
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              value={finis[cat]}
              onChange={(e) => setFinis((f) => ({ ...f, [cat]: e.target.value }))}
            >
              {(FINIS[cat] as readonly Fini[]).map((f) => <option key={f.cle} value={f.cle}>{f.libelle}</option>)}
            </select>
          </label>
        ))}
      </div>}

      {sc.suppositions.length > 0 && (
        <div className="space-y-1 rounded-md border border-dashed border-warning/60 bg-warning/10 p-2 text-xs text-warning">
          <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-3.5 w-3.5" /> Supposé dans cette vue (arêtes en pointillé)</p>
          <ul className="ml-5 list-disc">{sc.suppositions.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      )}
      <p className={cn("text-xs text-muted-foreground")}>
        Volumes schématiques pour visualiser l&apos;aménagement — pas un rendu photoréaliste.{" "}
        {noteFinis ?? (finisImposes ? "Les finis de cette variante se choisissent dans la carte « Variante »." : "Les finis choisis ici ne sont pas enregistrés.")}
      </p>
    </div>
  );
}
