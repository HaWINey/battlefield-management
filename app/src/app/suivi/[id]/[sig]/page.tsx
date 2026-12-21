import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import localFont from "next/font/local";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { LOGO_SVG, LOGO_VIEWBOX } from "../../../soumission/marque/logo";
import { lienTelephone } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { identiteDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { themeDeLOrganisation, urlFichierMarque } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import { lavis, paletteInfolettre, type Marque } from "@/lib/marque/marque";
import { ouvrirSuiviPublic } from "@/lib/projects/suivi-client";
import { verifyProjectToken } from "@/lib/public-link";
import { VueSuivi } from "@/components/client-projet/vue-suivi";
import { AvenantsClient } from "@/components/client-projet/avenants-client";
import { avenantsPourClient } from "@/lib/projects/avenant-client";
import { conceptionDeProjet } from "@/lib/configurateur-3d/serveur/conception-projet";
import { ConceptionSuivi } from "@/components/configurateur/conception-suivi";
import { SignalementSimple } from "@/components/configurateur/signaler-probleme";
import { PortfolioClient } from "@/components/client-projet/portfolio-client";
import { portfolioDeProjet } from "@/lib/configurateur-3d/serveur/portfolio";

const montserrat = localFont({ src: "../../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/** Identité du site public, comme la page de signature des soumissions. */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

function Logo({ marque, nom, className, sombre }: { marque: Marque; nom: string; className?: string; sombre?: boolean }) {
  if (marque.logosIntegres)
    return <svg viewBox={LOGO_VIEWBOX} className={className} fill="currentColor" role="img" aria-label={nom} dangerouslySetInnerHTML={{ __html: LOGO_SVG }} />;
  const url = (sombre && urlFichierMarque(marque, "logo-sombre")) || (!sombre && urlFichierMarque(marque, "logo")) || null;
  // eslint-disable-next-line @next/next/no-img-element -- logo servi par /api/marque (taille inconnue)
  if (url) return <img src={url} alt={nom} className={className} />;
  return <span className="text-lg font-semibold tracking-tight">{nom}</span>;
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** noindex et aucun référent : le jeton de l'adresse ne part jamais vers un autre site. */
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { id: string; sig: string } }): Promise<Metadata> {
  const identite = await identiteDeLigne("Project", "id", params.id, verifyProjectToken(params.id, params.sig));
  return { title: { absolute: identite ? `Suivi de vos travaux | ${identite.nom}` : "Suivi de vos travaux" }, robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
}

/**
 * Page PUBLIQUE de suivi du projet pour le client (lot 7.1) : lien signé HMAC du projet (aucun compte).
 * Jeton invalide ou projet inconnu : le même 404. Aucune action serveur (rien dans PAGES_A_ACTIONS_PUBLIQUES) ; seule
 * écriture possible : signer ou refuser un avenant ENVOYÉ, par les routes /api/public/suivi/…/avenant (avenant-client.ts).
 * Données : lib/projects/suivi-client.ts (jamais de coût interne, d'heures, de fournisseur ni de sous-traitant).
 */
async function PageSuiviOrg({ params }: { params: { id: string; sig: string } }) {
  noStore();
  const d = await ouvrirSuiviPublic(params.id, params.sig);
  if (!d) notFound();
  const identite = await getIdentite();
  const avenants = await avenantsPourClient(params.id);
  // I5 : 3D de la version signée (lecture seule) ; rien de nouveau sans version signée
  const conception = d.conception ? await conceptionDeProjet(params.id, { pour: "client" }).catch(() => null) : null;
  const marque = identite.marque;
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const telephone = telephoneSoumission(identite);
  const telLien = lienTelephone(identite.telephoneSoumissions);
  const racine = `/api/public/suivi/${encodeURIComponent(params.id)}/${encodeURIComponent(params.sig)}`;
  const base = `${racine}/photo`;
  // J2 : « Signaler un problème » (dans la 3D si elle existe) ; J3 : permission du portfolio
  const signalement = { url: `${racine}/signalement`, telephone };
  const portfolio = await portfolioDeProjet(params.id).catch(() => null);

  return (
    <div style={marque.operatrice ? THEME_OPERATRICE : undefined} className={`${marque.operatrice ? `${montserrat.variable} ` : ""}flex min-h-screen flex-col bg-background text-foreground`} data-page-suivi>
      <StyleMarque theme={themeOrg} />
      <div className="flex flex-1 flex-col" style={marque.operatrice ? { fontFamily: "var(--font-marque), system-ui, sans-serif" } : undefined}>
        <header className="border-b bg-background">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
            <a href={identite.siteUrl ?? undefined} target="_blank" rel="noreferrer noopener" aria-label={`${identite.nom}, site Web`}><Logo marque={marque} nom={identite.nom} className="h-7 w-auto sm:h-8" /></a>
            <a href={telLien} className="text-sm font-medium text-primary hover:underline">{telephone}</a>
          </div>
        </header>
        <div className="border-b" style={{ backgroundColor: lavis(marque) }}>
          <div className="mx-auto max-w-3xl px-4 py-8 sm:py-10">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary">Suivi de vos travaux</p>
            <h1 className="mt-2 text-3xl font-light tracking-tight sm:text-4xl">{d.nomProjet}</h1>
            {d.prenom && <p className="mt-3 text-sm text-muted-foreground">Bonjour {d.prenom}, voici où en est votre projet. Cette page se met à jour au fil des travaux.</p>}
          </div>
        </div>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
          <AvenantsClient avenants={avenants} base={`/api/public/suivi/${encodeURIComponent(params.id)}/${encodeURIComponent(params.sig)}/avenant`} entreprise={identite.nom} telephone={telephone} />
          <VueSuivi
            d={d}
            urlPhoto={(id, w) => `${base}/${encodeURIComponent(id)}${w === 480 ? "?w=480" : ""}`}
            telephone={telephone}
            telLien={telLien}
            courriel={identite.courriel}
            conception3d={conception ? (
              <ConceptionSuivi scene={conception.scene} catalogue={conception.catalogue} choix={conception.choix} recap={conception.recap} lien={conception.lien} signalement={signalement}
                mention={`${conception.libelle}, signée le ${new Date(conception.signeeLe).toLocaleDateString("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" })}.`} />
            ) : undefined}
          />
          <div className="mt-6 space-y-4">
            {!conception && (
              <section className="space-y-2" data-signalement-simple>
                <h2 className="text-lg font-medium">Un problème ?</h2>
                <p className="text-sm text-muted-foreground">Décrivez-le, joignez une photo : notre équipe vous rappelle.</p>
                <SignalementSimple url={signalement.url} telephone={telephone} />
              </section>
            )}
            {portfolio && <PortfolioClient url={`${racine}/portfolio`} permisAuDepart={portfolio.permission?.permis === true} entreprise={identite.nom} />}
          </div>
        </main>
        <footer style={{ backgroundColor: "#141112", color: "#e7e0e2" }}>
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-3 px-4 py-8 text-center">
            <Logo marque={marque} nom={identite.nom} className="h-6 w-auto text-white" sombre />
            {marque.operatrice && <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: paletteInfolettre(marque).bright }}>Construction · Rénovation · Terrassement</p>}
            <p className="text-xs">
              <a href={telLien} className="hover:underline">{telephone}</a>
              {identite.site && <> · <a href={identite.siteUrl ?? undefined} target="_blank" rel="noreferrer noopener" className="hover:underline">{identite.site}</a></>}
              {identite.rbq && <> · {identite.rbq}</>}
            </p>
            <p className="text-[11px] opacity-70">{identite.raisonSociale}</p>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default async function PageSuivi(a0: Parameters<typeof PageSuiviOrg>[0]) {
  // Jeton vérifié AVANT de chercher l'organisation de la ligne : sans jeton valide, rien ne dit si le projet existe
  // (ni « entreprise indisponible », ni autre réponse que ce 404).
  if (!verifyProjectToken(a0.params.id, a0.params.sig)) notFound();
  return dansOrgDeLigne("Project", "id", a0.params.id, () => PageSuiviOrg(a0), pageIndisponible);
}
