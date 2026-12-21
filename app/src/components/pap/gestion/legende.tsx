"use client";
/** Plan 18 (docs/plan/18-porte-a-porte.md, T3.3, chantier F) — légende des couleurs d'épingles du mode choisi. */
import type { EntreeLegende } from "./echelles";

export function Legende({ entrees, titre }: { entrees: EntreeLegende[]; titre: string }) {
  return (
    <figure className="space-y-1.5">
      <figcaption className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{titre}</figcaption>
      <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {entrees.map((e) => (
          <li key={`${e.couleur}-${e.libelle}`} className="flex items-center gap-2 text-sm">
            <span aria-hidden className="h-3.5 w-3.5 flex-none rounded-full border border-black/25" style={{ background: e.couleur }} />
            <span className="truncate">{e.libelle}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
