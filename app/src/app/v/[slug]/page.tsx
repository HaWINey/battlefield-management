/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — carte d'affaires et accroche-porte QR, page PUBLIQUE /v/<slug> à
 * l'identité de l'entreprise (OPERATRICE pour l'opératrice, thème de l'organisation sinon ; aucun composant poste/).
 * Organisation = celle du VendeurPap du slug ; fonction porte_a_porte exigée (sinon 404). Vendeur désactivé : la page
 * montre l'entreprise seule, sans le vendeur (et le lead n'est attribué à personne).
 * ?p=<porteId>.<signature> : accroche-porte « Pas là » → le lead est rattaché à la porte (lib/pap/motivation-lien.ts).
 */
import { notFound } from "next/navigation";
import localFont from "next/font/local";
import type { CSSProperties } from "react";
import { LOGO_SVG, LOGO_VIEWBOX } from "../../soumission/marque/logo";
import { lienTelephone, telephoneFormate } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { identiteDeLigne } from "@/lib/organisation/page-publique";
import { getOrgId } from "@/lib/organisation/contexte";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { themeDeLOrganisation, urlFichierMarque } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import type { Marque } from "@/lib/marque/marque";
import { etatFonction } from "@/lib/acces/garde";
import { carteDuSlug, photoVendeurDe } from "@/lib/pap/motivation-donnees";
import { slugValide } from "@/lib/pap/vendeurs";
import { TYPES_TRAVAUX_CARTE, TEXTE_CONSENTEMENT_CARTE } from "@/lib/pap/motivation";
import { FormulaireCarte } from "./formulaire";

const montserrat = localFont({ src: "../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/** Identité du site public (mêmes valeurs que la page de réservation /rdv/). */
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

export const dynamic = "force-dynamic";

// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { slug: string } }) {
  const identite = await identiteDeLigne("VendeurPap", "slug", params.slug, slugValide(params.slug));
  return { title: identite ? `Estimation gratuite | ${identite.nom}` : "Estimation gratuite", robots: { index: false, follow: false } };
}

interface Props { params: { slug: string }; searchParams: { p?: string } }

async function PageCarteOrg({ params, searchParams }: Props) {
  const orgId = await getOrgId();
  if ((await etatFonction("porte_a_porte", orgId)) !== "permis") notFound();
  const carte = await carteDuSlug(orgId, params.slug);
  if (!carte) notFound();
  const identite = await getIdentite();
  const marque = identite.marque;
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const telephone = telephoneFormate(identite.telephone, " ");
  const telLien = lienTelephone(identite.telephone);
  const photoVendeur = carte.vendeur?.photo ? await photoVendeurDe(orgId, params.slug) : null;
  const src = (id: string, w: number) => `/api/pap/motivation/photo/${encodeURIComponent(params.slug)}/${id}?w=${w}`;

  return (
    <div style={marque.operatrice ? THEME_OPERATRICE : undefined} className={`${marque.operatrice ? `${montserrat.variable} ` : ""}min-h-screen bg-background text-foreground`}>
      <StyleMarque theme={themeOrg} />
      <div style={marque.operatrice ? { fontFamily: "var(--font-marque), system-ui, sans-serif" } : undefined}>
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
            <Logo marque={marque} nom={identite.nom} />
            {telephone && <a href={telLien} className="text-sm font-semibold">{telephone}</a>}
          </div>
        </header>

        <main className="mx-auto max-w-2xl space-y-10 px-4 py-8">
          <section className="flex items-center gap-4">
            {photoVendeur ? (
              // eslint-disable-next-line @next/next/no-img-element -- photo réduite servie par l'API publique de la carte
              <img src={src(photoVendeur, 320)} alt={carte.vendeur!.prenom} className="h-20 w-20 shrink-0 rounded-full border border-border object-cover" />
            ) : null}
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Estimation gratuite</p>
              <h1 className="mt-1 text-2xl font-light sm:text-3xl">
                {carte.vendeur ? <>Bonjour, je suis {carte.vendeur.prenom}, de {identite.nom}</> : <>{identite.nom}</>}
              </h1>
              {identite.licenceRbq && <p className="mt-1 text-sm text-muted-foreground">Licence RBQ {identite.licenceRbq}</p>}
            </div>
          </section>

          {carte.vendeur?.presentation && <p className="whitespace-pre-line text-base">{carte.vendeur.presentation}</p>}

          <section aria-label="Nos engagements" className="grid gap-3 sm:grid-cols-3">
            {[
              ["Aucun paiement à la porte", "On ne vous demande jamais d'argent chez vous."],
              ["Estimation gratuite", "Sans obligation, à l'heure qui vous convient."],
              ["Entreprise d'ici", identite.licenceRbq ? `Licenciée RBQ ${identite.licenceRbq}.` : "Région de Québec."],
            ].map(([titre, texte]) => (
              <div key={titre} className="rounded-md border border-border bg-card p-4">
                <p className="font-semibold">{titre}</p>
                <p className="mt-1 text-sm text-muted-foreground">{texte}</p>
              </div>
            ))}
          </section>

          {carte.photos.length > 0 && (
            <section aria-label="Quelques réalisations">
              <h2 className="text-lg font-semibold">Quelques réalisations</h2>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {carte.photos.map((id) => (
                  // eslint-disable-next-line @next/next/no-img-element -- miniature sans métadonnées servie par l'API publique
                  <img key={id} src={src(id, 640)} alt="Réalisation en terrassement" loading="lazy" className="aspect-square w-full rounded-md border border-border object-cover" />
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="titre-estimation" className="rounded-md border border-border bg-card p-5">
            <h2 id="titre-estimation" className="text-lg font-semibold">Je veux une estimation</h2>
            <p className="mt-1 text-sm text-muted-foreground">Laissez vos coordonnées, on vous rappelle pour fixer le rendez-vous.</p>
            <FormulaireCarte
              slug={params.slug}
              porte={typeof searchParams.p === "string" ? searchParams.p.slice(0, 120) : null}
              types={TYPES_TRAVAUX_CARTE.map((t) => ({ ...t }))}
              consentement={TEXTE_CONSENTEMENT_CARTE.replace("l'entreprise", identite.nom)}
              cleTurnstile={process.env.TURNSTILE_SITE_KEY ?? ""}
              telephone={telephone}
              telLien={telLien}
            />
          </section>
        </main>
        <footer className="mx-auto max-w-2xl px-4 pb-10 text-xs text-muted-foreground">
          {[identite.nomEtRaison, identite.licenceRbq && `Licence RBQ ${identite.licenceRbq}`, identite.site].filter(Boolean).join(" · ")}
        </footer>
      </div>
    </div>
  );
}

export default async function PageCarte(a0: Props) {
  if (!slugValide(a0.params.slug)) notFound();
  return dansOrgDeLigne("VendeurPap", "slug", a0.params.slug, () => PageCarteOrg(a0), pageIndisponible);
}
