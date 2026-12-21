import { notFound } from "next/navigation";
import localFont from "next/font/local";
import type { CSSProperties } from "react";
import { prismaOrg } from "@/lib/organisation/db";
import { formatSlotFr } from "@/lib/availability";
import { RDV_PUBLIC, creneauxPublics, estTypeRdv, lienRdvValide, rdvAVenir } from "@/lib/visualiseur/rdv-public";
import { LOGO_SVG, LOGO_VIEWBOX } from "../../../../soumission/marque/logo";
import { ChoixCreneau } from "./choix-creneau";
import { lienTelephone, telephoneFormate } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { identiteDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { themeDeLOrganisation, urlFichierMarque } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import type { Marque } from "@/lib/marque/marque";

const montserrat = localFont({ src: "../../../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/** Identité du site public, comme la page de signature des soumissions. */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

/**
 * Logo (comme la page de signature) : opératrice sans logo déposé → logo de Exemple (inchangé) ; sinon le logo déposé de
 * l'organisation du lead, sinon son nom.
 */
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
export async function generateMetadata({ params }: { params: { leadId: string; type: string; sig: string } }) {
  const identite = await identiteDeLigne("Lead", "id", params.leadId, lienRdvValide(params.leadId, params.type, params.sig));
  return { title: identite ? `Réserver un rendez-vous | ${identite.nom}` : "Réserver un rendez-vous", robots: { index: false, follow: false } };
}

/** Page publique : le client choisit lui-même son créneau (lien signé reçu après le visualiseur du site). */
async function PageRdvOrg({ params }: { params: { leadId: string; type: string; sig: string } }) {
  if (!estTypeRdv(params.type) || !lienRdvValide(params.leadId, params.type, params.sig)) notFound();
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: params.leadId }, select: { title: true, address: true, archivedAt: true } });
  if (!lead || lead.archivedAt) notFound();
  const r = RDV_PUBLIC[params.type];
  const deja = await rdvAVenir(params.leadId);
  const creneaux = deja ? [] : await creneauxPublics(params.type, new Date(), { leadId: params.leadId });
  const prenom = lead.title.split(" ")[0];
  const identite = await getIdentite();
  const marque = identite.marque;
  // Opératrice : habillage du site de Exemple (THEME_OPERATRICE, Montserrat), inchangé ; autre organisation : son thème.
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const telephone = telephoneFormate(identite.telephone, " ");
  const telLien = lienTelephone(identite.telephone);

  return (
    <div style={marque.operatrice ? THEME_OPERATRICE : undefined} className={`${marque.operatrice ? `${montserrat.variable} ` : ""}min-h-screen bg-background text-foreground`}>
      <StyleMarque theme={themeOrg} />
      <div style={marque.operatrice ? { fontFamily: "var(--font-marque), system-ui, sans-serif" } : undefined}>
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
            <Logo marque={marque} nom={identite.nom} />
            <a href={telLien} className="text-sm font-semibold">{telephone}</a>
          </div>
        </header>
        <main className="mx-auto max-w-2xl px-4 py-8">
          <p className="text-xs font-medium uppercase tracking-widest text-primary">{r.titre}</p>
          <h1 className="mt-2 text-2xl font-light sm:text-3xl">{deja ? "Votre rendez-vous est confirmé" : `${prenom}, choisissez le moment qui vous convient`}</h1>
          {deja ? (
            <p className="mt-4 text-base">
              On se voit <strong>{formatSlotFr({ start: deja.dateHeure, end: deja.dateHeure })}</strong>. Pour changer la date, appelez-nous au {telephone}.
            </p>
          ) : (
            <>
              <p className="mt-3 text-sm text-muted-foreground">
                {params.type === "visite" ? "60 minutes à domicile, gratuit et sans obligation. On prend les mesures et on discute de votre projet." : "15 minutes au téléphone pour parler de votre projet. Gratuit et sans obligation."}
              </p>
              <ChoixCreneau telephone={telephone} telLien={telLien} creneaux={creneaux} type={params.type} adresseConnue={lead.address ?? ""} action={`/api/public/rdv/${params.leadId}/${params.type}/${params.sig}`} />
            </>
          )}
        </main>
        <footer className="mx-auto max-w-2xl px-4 pb-10 text-xs text-muted-foreground">{[identite.nomEtRaison, identite.licenceRbq && `Licence RBQ ${identite.licenceRbq}`, identite.site].filter(Boolean).join(" · ")}</footer>
      </div>
    </div>
  );
}

export default async function PageRdv(a0: Parameters<typeof PageRdvOrg>[0]) {
  return dansOrgDeLigne("Lead", "id", a0.params.leadId, () => PageRdvOrg(a0), pageIndisponible);
}
