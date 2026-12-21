import type { ReactNode } from "react";
import { icons, type LucideIcon } from "lucide-react";

/**
 * Widgets (vague 18) — icônes lucide RENDUES CÔTÉ SERVEUR (composant serveur, aucun « use client ») : la page passe au
 * composant client un dictionnaire nom → élément, pour ne pas charger toute la bibliothèque d'icônes dans le navigateur.
 * Nom inconnu : absent du dictionnaire (la carte met son repli).
 */
export function iconesPour(noms: Iterable<string>): Record<string, ReactNode> {
  const sortie: Record<string, ReactNode> = {};
  for (const nom of new Set(noms)) {
    const Icone: LucideIcon | undefined = (icons as Record<string, LucideIcon>)[nom];
    if (Icone) sortie[nom] = <Icone className="h-4 w-4" aria-hidden />;
  }
  return sortie;
}
