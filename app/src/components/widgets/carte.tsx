import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TailleWidget } from "@/lib/widgets/types";

/**
 * Widgets (vague 18) — CARTE d'un widget : titre, icône (élément déjà rendu, repli neutre), contenu. Grille : 2 colonnes
 * au téléphone, 4 au bureau (voir GRILLE_WIDGETS). Petit = 1 case ; moyen = 2 cases ; grand = 2 cases sur 2 rangées au
 * bureau (toute la largeur au téléphone). Composant neutre (ni hooks ni « use client »).
 */
export const GRILLE_WIDGETS = "grid grid-flow-row-dense grid-cols-2 gap-3 md:grid-cols-4";
/** Écran « telephone » : 2 colonnes même sur un grand écran. */
export const GRILLE_TELEPHONE = "grid grid-flow-row-dense grid-cols-2 gap-3";

export const CLASSE_TAILLE: Record<TailleWidget, string> = {
  petit: "col-span-1",
  moyen: "col-span-2",
  grand: "col-span-2 md:row-span-2",
};

export function RepliIcone() {
  return <span className="inline-block h-4 w-4 rounded-sm border-2 border-current opacity-60" aria-hidden />;
}

export function CarteWidget({
  titre,
  icone,
  taille,
  children,
  barre,
  className,
}: {
  titre: string;
  icone?: ReactNode;
  taille: TailleWidget;
  children: ReactNode;
  /** Commandes du mode « Modifier » (au-dessus du contenu). */
  barre?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-lg border bg-card p-3 text-card-foreground shadow-sm", CLASSE_TAILLE[taille], className)} aria-label={titre}>
      <header className="mb-2 flex items-center gap-2 text-muted-foreground">
        <span className="shrink-0">{icone ?? <RepliIcone />}</span>
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide">{titre}</h2>
      </header>
      {barre}
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}
