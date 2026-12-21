import { MESSAGE_INDISPONIBLE } from "@/lib/organisation/statut";

/**
 * Page publique d'une entreprise SUSPENDUE ou FERMÉE (module 13 R15/R17) : neutre (ni nom, ni marque, ni donnée),
 * même rendu pour toutes les pages publiques (signature, portail, partage, demandes de prix, infolettre, rendez-vous…).
 */
export function PageIndisponible() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-2 p-6 text-center" data-page-indisponible="">
      <h1 className="text-xl font-semibold">{MESSAGE_INDISPONIBLE}</h1>
      <p className="text-sm text-muted-foreground">Réessayez plus tard.</p>
    </main>
  );
}

/** Pour dansOrgDeLigne(…, pageIndisponible). */
export const pageIndisponible = () => <PageIndisponible />;
