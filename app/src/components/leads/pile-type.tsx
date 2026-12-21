"use client";

// Piles par type de travaux sur le tableau des leads (plan 19, docs/plan/19-tableau-leads-piles.md).
// Fermée : la carte du dessus + 1 ou 2 cartes décalées dessous (on voit l'épaisseur), le nombre, le point « nouveau ».
// Ouverte : un en-tête qui la referme, les cartes se déplient en dessous (rendues par leads-board.tsx, qui garde le glisser).
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn, formatCAD } from "@/lib/utils";
import { PointNouveau } from "@/components/pastilles";
import { IconeType, styleType } from "@/components/leads/pastille-type";
import type { BoardLead, TypeTableau } from "@/app/(app)/leads/leads-board";

/** Type affiché pour les leads sans type. */
export const NON_CLASSE: TypeTableau = { id: "aucun", libelle: "Non classés", couleur: "#94a3b8", icone: "tag" };

const TEXTE_TYPE = "[color:var(--type-c)] dark:[color:color-mix(in_srgb,var(--type-c)_55%,white)]";

export function PileFermee({ type, leads, pulse, onOuvrir }: { type: TypeTableau; leads: BoardLead[]; pulse?: boolean; onOuvrir: () => void }) {
  const dessus = leads[0];
  const n = leads.length;
  const total = leads.reduce((a, l) => a + (l.valeurEstimee ?? 0), 0);
  const nouveaux = leads.filter((l) => l.nouveau).length;
  const enAttente = leads.filter((l) => l.attenteDe).length;
  const enRetard = leads.filter((l) => l.etape?.niveau === "retard").length;
  return (
    <button
      type="button"
      onClick={onOuvrir}
      aria-expanded={false}
      aria-label={`Ouvrir la pile ${type.libelle} : ${n} leads`}
      style={{ ...styleType(type.couleur), paddingBottom: n > 2 ? 10 : 5 }}
      className={cn("pile-leads relative block w-full text-left", pulse && "pile-pulse")}
    >
      {n > 2 && <span aria-hidden className="pile-couche-2 absolute inset-x-3 bottom-0 top-4 rounded-md border bg-card/60 shadow-sm" />}
      <span aria-hidden className="pile-couche-1 absolute inset-x-1.5 bottom-[5px] top-2 rounded-md border bg-card/85 shadow-sm" />
      <span className="pile-dessus relative block rounded-md border bg-card p-3 shadow-sm" style={{ borderLeft: `4px solid ${type.couleur}` }}>
        <span className="flex items-center justify-between gap-2">
          <span className={cn("flex min-w-0 items-center gap-1.5 text-xs font-semibold", TEXTE_TYPE)}>
            <IconeType icone={type.icone} className="h-3.5 w-3.5" />
            <span className="truncate">{type.libelle}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {nouveaux > 0 && <PointNouveau />}
            <span className="rounded-full px-2 py-0.5 text-2xs font-bold text-white [background-color:var(--type-c)]">{n}</span>
            <ChevronDown aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
          </span>
        </span>
        <span className="mt-1.5 block truncate text-sm font-medium">{dessus.title}</span>
        {(dessus.clientName || dessus.contactName) && <span className="block truncate text-xs text-muted-foreground">{dessus.clientName ?? dessus.contactName}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>+ {n - 1} autre{n - 1 > 1 ? "s" : ""}</span>
          {enAttente > 0 && <span>⏳ {enAttente}</span>}
          {enRetard > 0 && <span className="whitespace-nowrap font-medium text-destructive">{enRetard} en retard</span>}
          {total > 0 && <span className="font-medium text-foreground">{formatCAD(total)}</span>}
        </span>
      </span>
    </button>
  );
}

export function PileOuverte({ type, n, onFermer, children }: { type: TypeTableau; n: number; onFermer: () => void; children: ReactNode }) {
  return (
    <div
      style={styleType(type.couleur)}
      className="flex flex-col gap-2 rounded-lg border border-dashed p-1.5 [border-color:color-mix(in_srgb,var(--type-c)_50%,transparent)] [background-color:color-mix(in_srgb,var(--type-c)_5%,transparent)]"
    >
      <button
        type="button"
        onClick={onFermer}
        aria-expanded
        aria-label={`Refermer la pile ${type.libelle}`}
        className="flex w-full items-center justify-between rounded-md px-1.5 py-1 text-xs font-semibold hover:bg-muted"
      >
        <span className={cn("flex items-center gap-1.5", TEXTE_TYPE)}>
          <IconeType icone={type.icone} className="h-3.5 w-3.5" />
          {type.libelle} <span className="opacity-70">{n}</span>
        </span>
        <ChevronUp aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
      </button>
      {children}
    </div>
  );
}
