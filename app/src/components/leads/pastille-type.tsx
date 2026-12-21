// Pastille du type de travaux d'un lead (plan 18 « Porte-à-porte », section 5 et ticket T1.6).
// Couleur du type (réglable par organisation) + pictogramme lucide qui la double (daltonisme). Sans hook : utilisable
// dans un composant serveur comme client. Texte éclairci en mode sombre pour rester lisible.
import type { CSSProperties } from "react";
import { Bath, ChefHat, CookingPot, Hammer, House, PaintRoller, ShowerHead, Shovel, Sofa, Tag, Trees, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { IconeType } from "@/lib/leads/categorie-regles";

export const ICONES_LUCIDE: Record<IconeType, LucideIcon> = {
  shovel: Shovel,
  trees: Trees,
  "cooking-pot": CookingPot,
  "chef-hat": ChefHat,
  bath: Bath,
  "shower-head": ShowerHead,
  "paint-roller": PaintRoller,
  sofa: Sofa,
  hammer: Hammer,
  wrench: Wrench,
  house: House,
  tag: Tag,
};

export interface CategorieAffichee {
  libelle: string;
  couleur: string;
  icone?: string | null;
}

export function IconeType({ icone, className }: { icone?: string | null; className?: string }) {
  const I = ICONES_LUCIDE[(icone ?? "tag") as IconeType] ?? Tag;
  return <I aria-hidden className={cn("h-3 w-3 shrink-0", className)} />;
}

/** Variables de couleur d'un type (fond teinté, bordure, texte). */
export function styleType(couleur: string): CSSProperties {
  return { ["--type-c" as string]: couleur } as CSSProperties;
}

const CLASSES =
  "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium leading-4 " +
  "[background-color:color-mix(in_srgb,var(--type-c)_12%,transparent)] [border-color:color-mix(in_srgb,var(--type-c)_45%,transparent)] " +
  "[color:var(--type-c)] dark:[color:color-mix(in_srgb,var(--type-c)_55%,white)]";

export function PastilleType({
  categorie,
  className,
  compacte = false,
}: {
  categorie: CategorieAffichee | null | undefined;
  className?: string;
  /** Pictogramme seul (le libellé reste en info-bulle et pour les lecteurs d'écran). */
  compacte?: boolean;
}) {
  if (!categorie) return null;
  return (
    <span className={cn(CLASSES, compacte && "px-1.5", className)} style={styleType(categorie.couleur)} title={categorie.libelle}>
      <IconeType icone={categorie.icone} />
      {compacte ? <span className="sr-only">{categorie.libelle}</span> : <span className="truncate">{categorie.libelle}</span>}
    </span>
  );
}
