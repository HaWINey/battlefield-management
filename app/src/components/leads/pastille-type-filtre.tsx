"use client";
// Filtre par type de travaux d'une liste de leads rendue côté serveur (plan 18 « Porte-à-porte », ticket T1.6).
// Chaque élément arrive déjà rendu (ReactNode) avec l'id de son type ; le filtre ne fait que masquer.
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { IconeType, styleType } from "./pastille-type";

export interface TypeFiltre {
  id: string;
  libelle: string;
  couleur: string;
  icone: string | null;
}

export function ListeFiltreeParType({
  types,
  elements,
  className,
}: {
  types: TypeFiltre[];
  elements: { id: string; typeId: string | null; contenu: ReactNode }[];
  className?: string;
}) {
  const [filtre, setFiltre] = useState<"tous" | "aucun" | string>("tous");
  const visibles = elements.filter((e) => (filtre === "tous" ? true : filtre === "aucun" ? !e.typeId : e.typeId === filtre));
  const nonClasses = elements.filter((e) => !e.typeId).length;
  const presents = types.filter((t) => elements.some((e) => e.typeId === t.id));
  const neutre = (actif: boolean) =>
    cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors", actif ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted");
  return (
    <div className={className}>
      {presents.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par type de travaux">
          <button type="button" className={neutre(filtre === "tous")} onClick={() => setFiltre("tous")}>
            Tous les types <span className="opacity-70">{elements.length}</span>
          </button>
          {presents.map((t) => {
            const actif = filtre === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={actif}
                onClick={() => setFiltre(actif ? "tous" : t.id)}
                style={styleType(t.couleur)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  actif ? "border-[color:var(--type-c)] bg-[color:var(--type-c)] text-white" : "bg-card [border-color:color-mix(in_srgb,var(--type-c)_45%,transparent)] hover:bg-muted",
                )}
              >
                <IconeType icone={t.icone} className={cn("h-3.5 w-3.5", !actif && "[color:var(--type-c)] dark:[color:color-mix(in_srgb,var(--type-c)_55%,white)]")} />
                {t.libelle} <span className="opacity-70">{elements.filter((e) => e.typeId === t.id).length}</span>
              </button>
            );
          })}
          {nonClasses > 0 && (
            <button type="button" className={neutre(filtre === "aucun")} onClick={() => setFiltre("aucun")}>
              Non classés <span className="opacity-70">{nonClasses}</span>
            </button>
          )}
        </div>
      )}
      <ul className="divide-y">
        {visibles.map((e) => (
          <li key={e.id}>{e.contenu}</li>
        ))}
      </ul>
      {visibles.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Aucun lead de ce type.</p>}
    </div>
  );
}
