import localFont from "next/font/local";
import type { CSSProperties } from "react";
import { LOGO_SVG, LOGO_VIEWBOX } from "./soumission/marque/logo";
import { getIdentite, ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { lienTelephone, telephoneFormate } from "@/lib/organisation/identite";
import { avecOrganisation, organisationConnue } from "@/lib/organisation/contexte";

const montserrat = localFont({ src: "./soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/** Identité du site public de EXEMPLE (comme la page de signature et la réservation de RDV). */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

/** Autre compagnie, ou compagnie inconnue : palette neutre (aucune couleur de Exemple). */
const THEME_NEUTRE = {
  "--background": "0 0% 98%", "--foreground": "0 0% 10%", "--card": "0 0% 100%", "--card-foreground": "0 0% 10%",
  "--primary": "0 0% 15%", "--primary-foreground": "0 0% 98%", "--muted": "0 0% 95%", "--muted-foreground": "0 0% 40%",
  "--border": "0 0% 88%", "--input": "0 0% 53%", "--ring": "0 0% 15%", "--radius": "0.375rem",
} as CSSProperties;

export const metadata = { title: "Page introuvable", robots: { index: false, follow: false } };

/**
 * Adresse inconnue ou lien public périmé (L3-02) : page « Introuvable » en français, sans composants `poste/`. Les fiches
 * introuvables DANS le CRM gardent `app/(app)/not-found.tsx`. Identité (audit 2e organisation, F4) :
 *  - organisation CONNUE (imposée par la ligne d'une page publique, ou session) = Exemple : rendu OPERATRICE d'origine (logo,
 *    Montserrat, téléphone, site) ; autre compagnie : son nom, son téléphone et son site, palette neutre ;
 *  - organisation INCONNUE (adresse au hasard, sans session) : page NEUTRE, sans nom, logo ni téléphone de personne.
 * Paramètres lus au mieux (absents si la base ne répond pas). Jamais de repli sur l'opératrice (organisationConnue).
 */
export default async function PageIntrouvable() {
  const org = await organisationConnue();
  const rose = org === ORG_OPERATEUR_ID;
  const identite = org ? await avecOrganisation(org, () => getIdentite(org)).catch(() => null) : null;
  const tel = identite?.telephone ?? null;
  return (
    <div style={rose ? THEME_OPERATRICE : THEME_NEUTRE} className={`${rose ? montserrat.variable : ""} min-h-dvh bg-background text-foreground`}>
      <div style={{ fontFamily: rose ? "var(--font-marque), system-ui, sans-serif" : "system-ui, sans-serif" }}>
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
            {rose ? (
              <svg viewBox={LOGO_VIEWBOX} className="h-8 w-auto" fill="currentColor" role="img" aria-label={identite?.nom ?? "Exemple"} dangerouslySetInnerHTML={{ __html: LOGO_SVG }} />
            ) : identite?.nom ? (
              <span className="text-base font-semibold">{identite.nom}</span>
            ) : (
              <span />
            )}
            {tel ? <a href={lienTelephone(tel)} className="text-sm font-semibold">{telephoneFormate(tel, " ")}</a> : null}
          </div>
        </header>
        <main className="mx-auto max-w-2xl px-4 py-16">
          <p className="text-xs font-medium uppercase tracking-widest text-primary">Erreur 404</p>
          <h1 className="mt-2 text-2xl font-light sm:text-3xl">Page introuvable</h1>
          <p className="mt-4 text-base text-muted-foreground">
            {identite
              ? "Cette adresse n'existe pas ou le lien n'est plus valide. Vérifiez l'adresse, ou contactez-nous et nous vous enverrons un nouveau lien."
              : "Cette adresse n'existe pas ou le lien n'est plus valide. Vérifiez l'adresse, ou demandez un nouveau lien à l'entreprise qui vous l'a envoyé."}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {tel ? (
              <a href={lienTelephone(tel)} className="rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground">
                Nous appeler
              </a>
            ) : null}
            {identite?.siteUrl ? (
              <a href={identite.siteUrl} className="rounded-md border border-border px-5 py-2.5 text-sm font-semibold">
                Aller sur {identite.site}
              </a>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
