"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §9 iPad, chantier F) — disposition de la gestion : carte à gauche, panneau à
 * droite (iPad en paysage, ordinateur : écran ≥ 1024 px). En portrait et en Split View, UN SEUL panneau à la fois : un
 * sélecteur « Carte | <panneau> » en haut, et le panneau se pose PAR-DESSUS la carte (la carte reste montée : MapLibre
 * garde sa taille, sa position et ses tuiles).
 */
import { cn } from "@/lib/utils";

export type VuePanneau = "carte" | "panneau";

export function DeuxPanneaux({
  carte,
  panneau,
  vue,
  onVue,
  libellePanneau = "Détails",
  className,
}: {
  carte: React.ReactNode;
  panneau: React.ReactNode;
  vue: VuePanneau;
  onVue: (v: VuePanneau) => void;
  libellePanneau?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div role="tablist" aria-label="Affichage" className="grid grid-cols-2 gap-1 rounded-xl border bg-card p-1 lg:hidden">
        {(["carte", "panneau"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={vue === v}
            onClick={() => onVue(v)}
            className={cn("min-h-[44px] rounded-lg text-sm font-medium", vue === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
          >
            {v === "carte" ? "Carte" : libellePanneau}
          </button>
        ))}
      </div>
      <div className="relative grid h-[calc(100dvh-9rem)] min-h-[480px] grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
        <div className="relative min-h-0 overflow-hidden rounded-xl border">{carte}</div>
        <aside
          aria-label={libellePanneau}
          className={cn(
            "min-h-0 overflow-y-auto overscroll-contain rounded-xl border bg-card",
            // Petit écran : par-dessus la carte (même cadre), seulement quand on choisit le panneau.
            "absolute inset-0 z-10 lg:static lg:z-auto",
            vue === "panneau" ? "block" : "hidden lg:block",
          )}
        >
          {panneau}
        </aside>
      </div>
    </div>
  );
}
