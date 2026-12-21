import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { themeDeLOrganisation } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";

/**
 * Cadre des pages publiques de l'infolettre (même allure que les pages partenaire).
 * `identite` : celle de l'organisation de la LIGNE du lien (audit 2e organisation, C3) — un composant enfant est rendu
 * HORS du contexte avecOrganisation de la page : sans elle, il retombait sur l'identité de l'opératrice.
 */
export async function CadreInfolettre({ children, sousTitre = "Infolettre", identite }: { children: React.ReactNode; sousTitre?: string; identite?: Identite }) {
  const { nom, marque } = identite ?? (await getIdentite());
  // Thème de l'organisation (module 13 R19) ; opératrice : aucun (inchangé).
  const theme = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  return (
    <main className="min-h-screen bg-muted/40 pb-16">
      <StyleMarque theme={theme} />
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-xl items-center gap-3 px-4 py-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-marque-fonce text-sm font-bold text-primary-foreground">{nom.charAt(0).toLocaleUpperCase("fr-CA")}</span>
          <div>
            <p className="font-semibold leading-tight">{nom}</p>
            <p className="text-xs text-muted-foreground">{sousTitre}</p>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-xl space-y-6 px-4 pt-6">{children}</div>
    </main>
  );
}
