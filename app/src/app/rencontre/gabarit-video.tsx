import localFont from "next/font/local";
import type { CSSProperties, ReactNode } from "react";
import { LOGO_SVG, LOGO_VIEWBOX } from "../soumission/marque/logo";
import { lienTelephone, telephoneFormate } from "@/lib/organisation/identite";
import type { Identite } from "@/lib/organisation/identite";
import { themeDeLOrganisation, urlFichierMarque } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import type { Marque } from "@/lib/marque/marque";

const montserrat = localFont({ src: "../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/** Identité du site public, comme la page de réservation /rdv. */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

function Logo({ marque, nom }: { marque: Marque; nom: string }) {
  if (marque.logosIntegres)
    return <svg viewBox={LOGO_VIEWBOX} className="h-8 w-auto" fill="currentColor" role="img" aria-label={nom} dangerouslySetInnerHTML={{ __html: LOGO_SVG }} />;
  const url = urlFichierMarque(marque, "logo");
  // eslint-disable-next-line @next/next/no-img-element -- logo servi par /api/marque (taille inconnue)
  if (url) return <img src={url} alt={nom} className="h-8 w-auto" />;
  return <span className="text-lg font-semibold tracking-tight">{nom}</span>;
}

/**
 * Gabarit des pages publiques de vidéo (plan 21 /rencontre/<lead>/<sig> et vidéothèque /rencontre/v/<envoi>/<sig>) :
 * identité OPERATRICE (ou thème de l'organisation), en-tête avec téléphone, pied avec RBQ. `identite` = celle de l'organisation
 * de la LIGNE, calculée par la page (audit M3 : un composant enfant ne voit pas toujours le avecOrganisation de la page).
 */
export async function GabaritVideo({ identite, surtitre, titre, sousTitre, children }: { identite: Identite; surtitre: string; titre: ReactNode; sousTitre?: ReactNode; children: ReactNode }) {
  const marque = identite.marque;
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const telephone = telephoneFormate(identite.telephone, " ");
  return (
    <div style={marque.operatrice ? THEME_OPERATRICE : undefined} className={`${marque.operatrice ? `${montserrat.variable} ` : ""}min-h-screen bg-background text-foreground`}>
      <StyleMarque theme={themeOrg} />
      <div style={marque.operatrice ? { fontFamily: "var(--font-marque), system-ui, sans-serif" } : undefined}>
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
            <Logo marque={marque} nom={identite.nom} />
            <a href={lienTelephone(identite.telephone)} className="text-sm font-semibold">{telephone}</a>
          </div>
        </header>
        <main className="mx-auto max-w-2xl px-4 py-8 text-center">
          <p className="text-xs font-medium uppercase tracking-widest text-primary">{surtitre}</p>
          <h1 className="mt-2 text-2xl font-light sm:text-3xl">{titre}</h1>
          {sousTitre && <p className="mt-3 text-base">{sousTitre}</p>}
          <div className="mt-6">{children}</div>
          <p className="mt-6 text-sm text-muted-foreground">Une question ? Répondez simplement à notre message ou appelez-nous au {telephone}.</p>
        </main>
        <footer className="mx-auto max-w-2xl px-4 pb-10 text-center text-xs text-muted-foreground">{[identite.nomEtRaison, identite.licenceRbq && `Licence RBQ ${identite.licenceRbq}`, telephone, identite.site].filter(Boolean).join(" · ")}</footer>
      </div>
    </div>
  );
}
