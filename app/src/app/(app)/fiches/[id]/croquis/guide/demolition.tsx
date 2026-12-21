"use client";

import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import { HYPOTHESES_DEMOLITION_DEFAUT, quantitesDemolition, type HypothesesDemolition } from "@/lib/fiches/guide/demolition";
import { PanneauGuide } from "./panneau-guide";

const nombre = (x: number) => new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 }).format(x);
const CAPACITES = [10, 14, 20, 30, 40] as const;

/**
 * EXISTANT À DÉMOLIR : résumé des quantités (lecture de la fiche, rien n'est enregistré). Les hypothèses
 * principales se changent ici ; toutes sont écrites sous le tableau. Aucun prix : des quantités seulement.
 */
export function ResumeDemolition({ fiche, hypotheses: initiales }: { fiche: FicheSaisie; hypotheses?: Partial<HypothesesDemolition> }) {
  const [h, setH] = useState<Partial<HypothesesDemolition>>(initiales ?? {});
  const r = useMemo(() => quantitesDemolition(fiche, h), [fiche, h]);
  const armoires = h.armoiresExistantesADemolir ?? HYPOTHESES_DEMOLITION_DEFAUT.armoiresExistantesADemolir;
  const capacite = h.capaciteConteneurVg3 ?? HYPOTHESES_DEMOLITION_DEFAUT.capaciteConteneurVg3;
  return (
    <div className="space-y-3" data-demolition data-conteneurs={r.conteneurs}>
      <dl className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">Rebuts</dt>
          <dd className="text-2xl font-bold tabular-nums" data-demolition-total>{r.estimee ? "~" : ""}{nombre(r.totalVg3)} vg³</dd>
        </div>
        <div className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">Conteneurs de {capacite} vg³</dt>
          <dd className="text-2xl font-bold tabular-nums" data-demolition-conteneurs>{r.conteneurs}</dd>
        </div>
      </dl>

      {r.lignes.length === 0 ? (
        <p className="rounded-md bg-muted px-3 py-2 text-base text-muted-foreground">Rien à démolir dans cette pièce : aucun mur « À démolir », aucun élément marqué{armoires ? "" : ", armoires gardées"}.</p>
      ) : (
        <ul className="divide-y rounded-lg border" data-demolition-lignes>
          {r.lignes.map((l) => (
            <li key={l.cle} data-demolition-ligne={l.cle} className="flex min-h-14 items-center justify-between gap-2 px-3 py-2">
              <span className="text-base">{l.libelle}{l.detail && <span className="block text-xs text-muted-foreground">{l.detail}</span>}</span>
              <span className="text-right tabular-nums">
                <span className={cn("block text-lg font-semibold", l.estimee && "text-warning")}>{l.estimee ? "~" : ""}{nombre(l.quantite)} {l.unite}</span>
                {l.vg3 > 0 && <span className="block text-xs text-muted-foreground">{nombre(l.vg3)} vg³</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <label className="flex min-h-14 items-center gap-3 rounded-lg border px-3 text-base" data-demolition-armoires>
        <input type="checkbox" className="h-6 w-6" checked={armoires} onChange={(e) => setH((x) => ({ ...x, armoiresExistantesADemolir: e.target.checked }))} />
        Toutes les armoires et comptoirs existants partent
      </label>
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">Conteneur</p>
        <div className="grid grid-cols-5 gap-2" data-demolition-capacites>
          {CAPACITES.map((c) => (
            <button key={c} type="button" data-demolition-capacite={c} onClick={() => setH((x) => ({ ...x, capaciteConteneurVg3: c }))}
              className={cn("min-h-14 rounded-lg border text-base font-medium tabular-nums", capacite === c ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{c}</button>
          ))}
        </div>
      </div>

      {r.manques.length > 0 && (
        <ul className="space-y-1" data-demolition-manques>
          {r.manques.map((m) => <li key={m} className="rounded-md bg-warning-doux px-3 py-2 text-sm text-warning">{m}</li>)}
        </ul>
      )}
      <details className="rounded-lg border px-3 py-2 text-sm text-muted-foreground" data-demolition-hypotheses>
        <summary className="min-h-11 cursor-pointer py-2 font-medium text-foreground">Hypothèses du calcul</summary>
        <ul className="list-disc space-y-0.5 pb-2 pl-5">{r.hypotheses.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="pb-2">Pour marquer un élément à démolir : écrivez « à démolir » dans sa note. Un mur se marque « À démolir » dans ses propriétés.</p>
      </details>
    </div>
  );
}

/** Le même résumé en panneau plein écran (ouvert depuis le croquis). */
export function PanneauDemolition({ fiche, surFermer }: { fiche: FicheSaisie; surFermer: () => void }) {
  return (
    <PanneauGuide data="demolition" titre="Existant à démolir" sousTitre={fiche.nom} surFermer={surFermer}>
      <ResumeDemolition fiche={fiche} />
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><Trash2 className="h-4 w-4" /> Quantités seulement, jamais de prix : l&apos;estimation les reprend ou non.</p>
    </PanneauGuide>
  );
}
