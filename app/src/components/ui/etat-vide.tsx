import * as React from "react";
import Link from "next/link";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * L11-09 : état vide commun. Une liste vide dit quoi faire : icône, titre, phrase, UNE action principale et une
 * secondaire facultative. Composant serveur (aucun état) : utilisable dans une page serveur et dans `vide` de
 * TableauDonnees (sans cadre : le tableau dessine déjà le sien). Couleurs du thème seulement (clair + sombre).
 *
 *   <EtatVide icone={<Users />} titre="Aucun lead pour l'instant"
 *     phrase="Les demandes du site et des pubs arrivent ici toutes seules."
 *     action={{ libelle: "Ajouter un lead", href: "/leads/nouveau" }} />
 *
 * Action = lien ({ libelle, href }) ou bouton déjà fait (élément React, p. ex. un bouton client qui ouvre une fenêtre).
 */
export type ActionEtatVide = { libelle: string; href: string } | React.ReactElement;

export interface EtatVideProps {
  titre: React.ReactNode;
  phrase?: React.ReactNode;
  /** Icône lucide (élément) ; défaut : boîte vide. false = sans icône. */
  icone?: React.ReactNode | false;
  action?: ActionEtatVide;
  secondaire?: ActionEtatVide;
  /** Bordure pointillée et marges (usage seul, hors TableauDonnees). */
  cadre?: boolean;
  className?: string;
}

function rendreAction(a: ActionEtatVide, principale: boolean) {
  if (React.isValidElement(a)) return a;
  const { libelle, href } = a as { libelle: string; href: string };
  return (
    <Button asChild size="sm" variant={principale ? "default" : "outline"}>
      <Link href={href}>{libelle}</Link>
    </Button>
  );
}

export function EtatVide({ titre, phrase, icone, action, secondaire, cadre, className }: EtatVideProps) {
  return (
    <div
      data-etat-vide
      className={cn(
        "flex flex-col items-center gap-2 px-4 text-center",
        cadre ? "rounded-lg border border-dashed py-10" : "py-2",
        className,
      )}
    >
      {icone !== false && (
        <span aria-hidden className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:h-5 [&_svg]:w-5">
          {icone ?? <Inbox />}
        </span>
      )}
      <p className="text-sm font-medium text-foreground">{titre}</p>
      {phrase && <p className="max-w-md text-sm text-muted-foreground">{phrase}</p>}
      {(action || secondaire) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {action && rendreAction(action, true)}
          {secondaire && rendreAction(secondaire, false)}
        </div>
      )}
    </div>
  );
}
