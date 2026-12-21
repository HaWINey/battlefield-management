import type { Identite } from "@/lib/organisation/identite";

/**
 * Cadre commun des pages publiques partenaire (même en-tête que la page de soumission).
 * `large` : pages qui affichent un document (entente) — conteneur plus large.
 * `identite` : celle de l'organisation de la LIGNE, calculée par la page (audit M3 : un composant enfant ne voit pas
 * toujours le avecOrganisation de la page ; plus de getIdentite() à l'aveugle ici).
 */
export function CadrePartenaire({ children, large = false, identite }: { children: React.ReactNode; large?: boolean; identite: Pick<Identite, "nom"> }) {
  const largeur = large ? "max-w-4xl" : "max-w-xl";
  return (
    <main className="min-h-screen bg-muted/40 pb-16">
      <header className="border-b bg-card">
        <div className={`mx-auto flex ${largeur} items-center gap-3 px-4 py-4`}>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-marque-fonce text-sm font-bold text-primary-foreground">
            {identite.nom.charAt(0).toLocaleUpperCase("fr-CA")}
          </span>
          <div>
            <p className="font-semibold leading-tight">{identite.nom}</p>
            <p className="text-xs text-muted-foreground">Partenariats</p>
          </div>
        </div>
      </header>
      <div className={`mx-auto ${largeur} space-y-6 px-4 pt-6`}>{children}</div>
    </main>
  );
}
