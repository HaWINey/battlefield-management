import { notFound } from "next/navigation";
import localFont from "next/font/local";
import type { CSSProperties } from "react";
import { prismaOrg } from "@/lib/organisation/db";
import { LOGO_SVG, LOGO_VIEWBOX } from "../../../soumission/marque/logo";
import { lienTelephone } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { identiteDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { themeDeLOrganisation, urlFichierMarque } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import { lavis, type Marque } from "@/lib/marque/marque";
import { libelleTypePiece } from "@/lib/fiches/types";
import { elementsDePiece, normaliserElements } from "@/lib/materiaux/elements";
import { lienExpire, verifierPlanche } from "@/lib/materiaux/avis";
import { ReponseAvis } from "./reponse-avis";

const montserrat = localFont({ src: "../../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/** Identité du site public, comme la page de signature des soumissions. */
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
export async function generateMetadata({ params }: { params: { id: string; sig: string } }) {
  const identite = await identiteDeLigne("PlancheMateriaux", "id", params.id, verifierPlanche(params.id, params.sig));
  return { title: identite ? `Votre projet | ${identite.nom}` : "Votre projet", robots: { index: false, follow: false } };
}

/**
 * Page publique : le client voit la direction proposée (rendus IA + matériaux en mots, JAMAIS de prix ni de quantité)
 * et répond « J'aime cette direction » / « J'aimerais des changements ». Lien signé reçu par courriel, 60 jours.
 */
async function PageApercuOrg({ params }: { params: { id: string; sig: string } }) {
  if (!verifierPlanche(params.id, params.sig)) notFound();
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id: params.id } });
  if (!p || p.avisStatut === "BROUILLON" || lienExpire(p.avisEnvoyeAt)) notFound();
  const docs = await db.document.findMany({ where: { id: { in: p.renduIds } }, select: { id: true } });
  const rendus = p.renduIds.filter((id) => docs.some((d) => d.id === id));
  const defs = elementsDePiece(p.piece);
  const choix = normaliserElements(p.piece, p.elements).filter((e) => e.description);
  const identite = await getIdentite();
  const marque = identite.marque;
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const telephone = telephoneSoumission(identite);
  const telLien = lienTelephone(identite.telephoneSoumissions);
  const piece = libelleTypePiece(p.piece);
  const reponse = p.avisStatut === "APPROUVEE" || p.avisStatut === "CHANGEMENTS" ? p.avisStatut : null;

  return (
    <div style={marque.operatrice ? THEME_OPERATRICE : undefined} className={`${marque.operatrice ? `${montserrat.variable} ` : ""}min-h-screen bg-background text-foreground`} data-page-apercu>
      <StyleMarque theme={themeOrg} />
      <div style={marque.operatrice ? { fontFamily: "var(--font-marque), system-ui, sans-serif" } : undefined}>
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
            <Logo marque={marque} nom={identite.nom} />
            <a href={telLien} className="text-sm font-semibold">{telephone}</a>
          </div>
        </header>
        <div className="border-b" style={{ backgroundColor: lavis(marque) }}>
          <div className="mx-auto max-w-3xl px-4 py-8">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary">Votre projet · {piece}</p>
            <h1 className="mt-2 text-3xl font-light tracking-tight">La direction proposée</h1>
            <p className="mt-3 text-sm text-muted-foreground">Avant de finaliser votre soumission, dites-nous si on s&apos;en va dans la bonne direction.</p>
          </div>
        </div>
        <main className="mx-auto max-w-3xl space-y-8 px-4 py-8">
          {rendus.length > 0 && (
            <section className="space-y-3">
              {rendus.map((id) => (
                // eslint-disable-next-line @next/next/no-img-element -- image servie par la route publique signée
                <img key={id} src={`/api/public/apercu/${p.id}/${params.sig}/image/${id}`} alt={`${piece} rénovée, image d'inspiration`} className="w-full rounded-md border border-border" />
              ))}
              <p className="text-xs text-muted-foreground">Images d&apos;inspiration générées par IA : le résultat final peut différer. Seule la description écrite de la soumission engage {identite.nom}.</p>
            </section>
          )}
          {(p.style || choix.length > 0) && (
            <section className="rounded-md border border-border bg-card p-5">
              <h2 className="text-lg font-semibold">Les matériaux choisis</h2>
              {p.style && <p className="mt-1 text-sm text-muted-foreground">Style : {p.style}</p>}
              <dl className="mt-4 divide-y divide-border">
                {choix.map((e) => (
                  <div key={e.cle} className="grid gap-1 py-2 sm:grid-cols-[200px_1fr]">
                    <dt className="text-sm font-medium">{defs.find((d) => d.cle === e.cle)?.libelle ?? e.cle}</dt>
                    <dd className="text-sm">{e.description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <ReponseAvis action={`/api/public/apercu/${p.id}/${params.sig}`} dejaRepondu={reponse} commentaire={p.avisCommentaire ?? ""} telephone={telephone} telLien={telLien} />
        </main>
        <footer className="mx-auto max-w-3xl px-4 pb-10 text-xs text-muted-foreground">{[identite.nomEtRaison, identite.licenceRbq && `Licence RBQ ${identite.licenceRbq}`, identite.site].filter(Boolean).join(" · ")}</footer>
      </div>
    </div>
  );
}

export default async function PageApercu(a0: Parameters<typeof PageApercuOrg>[0]) {
  return dansOrgDeLigne("PlancheMateriaux", "id", a0.params.id, () => PageApercuOrg(a0), pageIndisponible);
}
