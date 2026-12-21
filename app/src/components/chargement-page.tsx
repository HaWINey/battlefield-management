/**
 * Squelette du bandeau et des blocs, avec reflet (globals.css .squelette), remplacé par la page qui entre en cascade
 * (AppShell .entree-page). Vitesse (passe 2) : n'est PLUS le loading.tsx de tout (app) — React garde un squelette affiché
 * au moins ~300 ms (étranglement des Suspense), une page rendue en 40 ms attendait donc ~370 ms au clic. Seules les
 * sections lentes ont un loading.tsx qui réexporte celui-ci ; ailleurs la page actuelle reste jusqu'à l'arrivée de la
 * suivante, avec la barre de progression (components/prechargement-intention.tsx). Chargement direct d'une page : la
 * frontière Suspense de components/app-shell.tsx affiche ce même squelette pendant le rendu serveur.
 */
export default function ChargementPage() {
  return (
    <div aria-busy="true" aria-label="Chargement" className="chargement-retarde">
      <div className="relative mb-6 h-[104px] overflow-hidden rounded-2xl border border-encre/10 bg-gradient-to-br from-card via-card to-primary/[0.07] dark:from-bandeau-de dark:via-bandeau-via dark:to-bandeau-a">
        <div className="bandeau-reflet absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-primary/[0.06] dark:via-white/[0.07] to-transparent [animation-iteration-count:infinite]" />
        <div className="absolute left-5 top-5 space-y-3">
          <div className="h-2.5 w-40 rounded-full bg-encre/10" />
          <div className="h-6 w-56 rounded-lg bg-encre/15" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="squelette h-28" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </div>
      <div className="squelette mt-4 h-64" />
    </div>
  );
}
