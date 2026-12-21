"use client";

import { Hand, Smartphone, Sun, Vibrate } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ReglagesChantier } from "./use-reglages-chantier";

/**
 * Classes du conteneur selon les réglages. Aucune couleur codée : seulement les JETONS (globals.css).
 * - gants : toute zone tactile du relevé grandit à 64 px et le texte des boutons grossit ;
 * - plein soleil : en thème clair, textes secondaires et bordures passent à la couleur du texte (contraste maximal) ;
 *   en thème sombre, les jetons de fond et de texte sont INVERSÉS (fond clair, texte foncé), ce qui se lit au soleil.
 *   L'inversion passe par deux niveaux (ZoneChantier) : le niveau extérieur garde les valeurs d'origine
 *   (--ps-fond, --ps-texte), l'intérieur les échange (une variable CSS ne peut pas se lire elle-même).
 */
export const CLASSES_GANTS =
  "[&_button]:min-h-16 [&_button]:min-w-16 [&_button]:text-lg [&_select]:min-h-16 [&_select]:text-lg [&_input]:min-h-16 [&_input]:text-lg [&_[role=button]]:min-h-16 [&_a]:min-h-12";
export const CLASSES_PLEIN_SOLEIL = cn(
  "bg-background text-foreground",
  "[--muted-foreground:var(--foreground)] [--border:var(--foreground)] [--input:var(--foreground)]",
  "dark:[--background:var(--ps-texte)] dark:[--foreground:var(--ps-fond)]",
  "dark:[--card:var(--ps-texte)] dark:[--card-foreground:var(--ps-fond)]",
  "dark:[--popover:var(--ps-texte)] dark:[--popover-foreground:var(--ps-fond)]",
  "dark:[--muted:var(--ps-texte)] dark:[--muted-foreground:var(--ps-fond)]",
  "dark:[--accent:var(--ps-texte)] dark:[--accent-foreground:var(--ps-fond)]",
  "dark:[--border:var(--ps-fond)] dark:[--input:var(--ps-fond)]",
);

/** Enveloppe de l'écran du relevé : applique le mode gants et le plein soleil à tout ce qu'elle contient. */
export function ZoneChantier({ reglages, className, children }: { reglages: Pick<ReglagesChantier, "gants" | "pleinSoleil">; className?: string; children: React.ReactNode }) {
  return (
    <div data-zone-chantier className="[--ps-fond:var(--background)] [--ps-texte:var(--foreground)]">
      <div
        data-gants={reglages.gants ? "1" : undefined}
        data-plein-soleil={reglages.pleinSoleil ? "1" : undefined}
        className={cn(reglages.gants && CLASSES_GANTS, reglages.pleinSoleil && CLASSES_PLEIN_SOLEIL, className)}
      >
        {children}
      </div>
    </div>
  );
}

function Bascule({ actif, onClick, icone, titre, detail, desactive, data }: {
  actif: boolean; onClick: () => void; icone: React.ReactNode; titre: string; detail: string; desactive?: boolean; data: string;
}) {
  return (
    <Button type="button" variant={actif ? "default" : "outline"} aria-pressed={actif} disabled={desactive} data-reglage={data}
      className="h-auto min-h-14 w-full justify-start gap-3 px-3 py-2 text-left" onClick={onClick}>
      <span className="shrink-0">{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{titre} : {actif ? "oui" : "non"}</span>
        <span className={cn("block whitespace-normal text-sm", actif ? "text-primary-foreground/90" : "text-muted-foreground")}>{detail}</span>
      </span>
    </Button>
  );
}

/** Panneau des réglages de chantier (quatre grosses bascules). */
export function ReglagesChantierPanneau({ reglages, changer, ecranTenu, ecranPossible, className }: {
  reglages: ReglagesChantier;
  changer: (p: Partial<ReglagesChantier>) => void;
  ecranTenu: boolean;
  ecranPossible: boolean;
  className?: string;
}) {
  return (
    <div data-reglages-chantier className={cn("grid gap-2 sm:grid-cols-2", className)}>
      <Bascule data="ecran" actif={reglages.ecranAllume} onClick={() => changer({ ecranAllume: !reglages.ecranAllume })} icone={<Smartphone className="h-6 w-6" />}
        titre="Écran toujours allumé" desactive={!ecranPossible}
        detail={!ecranPossible ? "Pas offert par ce navigateur." : reglages.ecranAllume ? (ecranTenu ? "L'écran ne s'éteint pas pendant le relevé." : "Demandé : revient dès que la page est au premier plan.") : "L'écran s'éteint selon les réglages de l'appareil."} />
      <Bascule data="gants" actif={reglages.gants} onClick={() => changer({ gants: !reglages.gants })} icone={<Hand className="h-6 w-6" />}
        titre="Mode gants" detail="Boutons et champs plus grands, faciles à toucher avec des gants." />
      <Bascule data="soleil" actif={reglages.pleinSoleil} onClick={() => changer({ pleinSoleil: !reglages.pleinSoleil })} icone={<Sun className="h-6 w-6" />}
        titre="Plein soleil" detail="Fond clair et textes au contraste maximal." />
      <Bascule data="vibrations" actif={reglages.vibrations} onClick={() => changer({ vibrations: !reglages.vibrations })} icone={<Vibrate className="h-6 w-6" />}
        titre="Vibrations" detail="Une vibration confirme chaque mesure reçue." />
    </div>
  );
}
