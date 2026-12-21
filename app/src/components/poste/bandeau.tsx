"use client";
import { cn } from "@/lib/utils";
import { useDansReglages } from "@/components/reglages/dans-reglages";
import { TuileStat, type Stat } from "./tuile-stat";

export interface BandeauProps {
  title: string;
  description?: React.ReactNode;
  /** Petit intitulé en capitales au-dessus du titre (défaut : « Battlefield Management »). */
  eyebrow?: string;
  /** Boutons d'action (à droite). */
  children?: React.ReactNode;
  /** Tuiles chiffrées sous le titre (pages d'accueil de section). */
  stats?: Stat[];
  /** Contenu libre sous le titre et les tuiles. */
  bas?: React.ReactNode;
  className?: string;
}

/**
 * Bandeau « poste de commande » (signature du tableau de bord) : dégradé, grille, halos
 * roses qui dérivent lentement, voyant vert. Suit le thème : carte claire teintée en mode clair, fond sombre
 * en mode sombre (couleurs « encre » = texte du thème ; boutons et champs suivent le thème).
 * Réservé au CRM : les pages publiques (soumission, portail, partenaires…) ne l'utilisent pas.
 * L11-11 : petits textes en encre ≥ /70 (contraste ≥ 4,5:1 sur le bandeau clair ET sombre, vérifié par
 * lib/marque/theme.test.ts) ; le voyant ne pulse plus si le système demande moins d'animations.
 */
export function Bandeau({ title, description, eyebrow, children, stats, bas, className }: BandeauProps) {
  const grand = Boolean(stats?.length || bas);
  // Dans les Réglages : en-tête simple aux couleurs du thème (pas d'îlot sombre dans la fenêtre).
  if (useDansReglages()) {
    return (
      <section data-bandeau="reglages" className={cn("mb-5 border-b pb-4", className)}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
        </div>
        {stats && stats.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-lg border bg-card p-3">
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="mt-1 text-lg font-semibold">{String(s.valeur)}</p>
              </div>
            ))}
          </div>
        )}
        {bas && <div className="mt-4">{bas}</div>}
      </section>
    );
  }
  return (
    <section
      data-bandeau
      className={cn(
        "relative mb-6 overflow-hidden rounded-2xl border border-encre/10 bg-gradient-to-br from-card via-card to-primary/[0.07] text-encre dark:from-bandeau-de dark:via-bandeau-via dark:to-bandeau-a shadow-[0_0_60px_-28px_rgb(var(--marque-lueur)/0.5)]",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 text-encre opacity-[0.05] dark:opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(currentColor 1px,transparent 1px),linear-gradient(90deg,currentColor 1px,transparent 1px)",
          backgroundSize: "34px 34px",
        }}
      />
      <div aria-hidden className="bandeau-halo pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/15 blur-3xl dark:bg-primary/30" />
      <div aria-hidden className="bandeau-halo-2 pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-marque-halo/10 blur-3xl dark:bg-marque-halo/15" />
      {/* Reflet qui balaie le bandeau une fois à l'arrivée sur la page */}
      <div aria-hidden className="bandeau-reflet pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-primary/[0.06] dark:via-white/[0.07] to-transparent" />

      <div className={cn("relative", grand ? "p-5 sm:p-7" : "p-4 sm:p-5")}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-2xs font-medium uppercase tracking-[0.28em] text-encre/70">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75 motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
              </span>
              {eyebrow ?? "Battlefield Management"}
            </p>
            <h1 className={cn("mt-1.5 font-bold tracking-tight", grand ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl")}>{title}</h1>
            {description && <p className="mt-1 text-sm text-encre/75">{description}</p>}
          </div>
          {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
        </div>
        {stats && stats.length > 0 && (
          <div
            className={cn(
              "cascade mt-5 grid grid-cols-2 gap-3",
              stats.length >= 5 ? "sm:grid-cols-3 lg:grid-cols-5" : stats.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3",
            )}
          >
            {stats.map((s) => (
              <TuileStat key={s.label} {...s} />
            ))}
          </div>
        )}
        {bas && <div className="mt-5">{bas}</div>}
      </div>
    </section>
  );
}
