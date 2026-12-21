/** Plan 18 (docs/plan/18-porte-a-porte.md, T7.2) — barre de progression d'un objectif (jetons du thème, aucune couleur codée). */
import { cn } from "@/lib/utils";

export function BarreProgression({ pourcentage, atteint, grande = false, className }: { pourcentage: number; atteint?: boolean; grande?: boolean; className?: string }) {
  const p = Math.max(0, Math.min(100, Math.round(pourcentage)));
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-muted", grande ? "h-4" : "h-2", className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}>
      <div className={cn("h-full rounded-full transition-[width] duration-500", atteint ? "bg-success" : "bg-primary")} style={{ width: `${p}%` }} />
    </div>
  );
}
