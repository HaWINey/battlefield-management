"use client";
// Choix du type de travaux sur la fiche d'un lead (plan 18 « Porte-à-porte », ticket T1.6) : un clic, comme le Responsable.
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Tag } from "lucide-react";
import { cn } from "@/lib/utils";
import { TitreReglage } from "@/components/reglages-rapides";
import { changerCategorie } from "@/app/(app)/leads/categorie-actions";
import { IconeType, styleType } from "./pastille-type";

export interface TypeChoix {
  id: string;
  libelle: string;
  couleur: string;
  icone: string | null;
}

export function ChoixTypeTravaux({ leadId, types, actuel, manuel }: { leadId: string; types: TypeChoix[]; actuel: string | null; manuel: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const choisir = (id: string | null, libelle: string) =>
    start(async () => {
      const r = await changerCategorie(leadId, id);
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else {
        toast.success(id ? `Type → ${libelle}` : "Type remis en automatique");
        router.refresh();
      }
    });
  return (
    <div>
      <TitreReglage icone={Tag}>Type de travaux</TitreReglage>
      <div className="flex flex-wrap gap-1.5">
        {types.map((t) => {
          const actif = actuel === t.id;
          return (
            <button
              key={t.id}
              type="button"
              disabled={pending}
              aria-pressed={actif}
              onClick={() => !actif || !manuel ? choisir(t.id, t.libelle) : undefined}
              style={styleType(t.couleur)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-all disabled:opacity-50",
                actif
                  ? "border-[color:var(--type-c)] bg-[color:var(--type-c)] text-white ring-2 ring-[color:var(--type-c)] ring-offset-1 ring-offset-background"
                  : "bg-muted/40 text-foreground [border-color:color-mix(in_srgb,var(--type-c)_40%,transparent)] hover:bg-muted",
              )}
            >
              <IconeType icone={t.icone} className={cn("h-3.5 w-3.5", !actif && "[color:var(--type-c)] dark:[color:color-mix(in_srgb,var(--type-c)_55%,white)]")} />
              {t.libelle}
            </button>
          );
        })}
        <button
          type="button"
          disabled={pending || !manuel}
          onClick={() => choisir(null, "")}
          title="Le type est choisi par les mots-clés (et l'IA si c'est ambigu)"
          className={cn(
            "rounded-full px-3 py-1 text-xs font-medium transition-all disabled:cursor-default",
            !manuel ? "bg-muted text-foreground ring-2 ring-primary" : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          Automatique
        </button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {manuel ? "Choisi à la main : le classement automatique n'y touche plus." : actuel ? "Classé automatiquement." : "Pas encore classé."}
      </p>
    </div>
  );
}
