import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { lienSignatureEntente } from "@/lib/partenaires/entente";
import { declarationClient, partenairePourFormulaire, verifierLienReferer } from "@/lib/partenaires/reference";
import { CadrePartenaire } from "../../../cadre";
import { FormulaireReference } from "./formulaire";
import { getIdentite } from "@/lib/organisation/parametres";
import { identiteDeLigne, pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { rid: string; sig: string } }): Promise<Metadata> {
  const identite = await identiteDeLigne("Referrer", "id", params.rid, verifierLienReferer(params.rid, params.sig));
  return { title: identite ? `Référer un client — ${identite.nom}` : "Référer un client", robots: { index: false, follow: false } };
}

/** Page PUBLIQUE : lien personnel permanent d'un partenaire pour nous référer un client (annexe A). */
async function RefererPageOrg({ params }: { params: { rid: string; sig: string } }) {
  const identite = await getIdentite();
  if (!verifierLienReferer(params.rid, params.sig)) notFound();
  const p = await partenairePourFormulaire(params.rid);
  if (!p) notFound();
  const prenom = p.r.nom.trim().split(/\s+/)[0];

  if (p.entente?.statut !== "SIGNEE") {
    return (
      <CadrePartenaire identite={identite}>
        <section className="rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-bold tracking-tight">Une dernière étape avant de nous référer un client</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Une référence n&apos;est reconnue que si notre entente de référencement est signée avant. Elle est déjà
            remplie à votre nom et se signe en ligne en 2 minutes.
          </p>
          {p.entente ? (
            <a href={lienSignatureEntente(p.entente.id)} className="mt-5 inline-flex h-11 items-center rounded-md bg-primary px-5 font-semibold text-primary-foreground">
              Signer l&apos;entente
            </a>
          ) : (
            <p className="mt-4 text-sm">Répondez au courriel de {(identite.representant ?? identite.nom).split(" ")[0]} ou textez-lui : il vous l&apos;envoie tout de suite.</p>
          )}
        </section>
      </CadrePartenaire>
    );
  }

  return (
    <CadrePartenaire identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Référer un client</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Bonjour {prenom}! Inscrivez les coordonnées de votre client et son projet. Son consentement (annexe A de
          l&apos;entente) se signe ici au doigt s&apos;il est avec vous, ou on lui envoie un lien par texto. Nous le
          contactons dans les 2 jours ouvrables et vous recevez une confirmation par courriel.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">Gardez ce lien : il sert pour tous vos prochains clients.</p>
      </section>
      <FormulaireReference rid={params.rid} sig={params.sig} declaration={declarationClient(p.r.nom, identite)} />
    </CadrePartenaire>
  );
}

export default async function RefererPage(a0: Parameters<typeof RefererPageOrg>[0]) {
  return pageDeLigne("Referrer", "id", a0.params.rid, () => RefererPageOrg(a0), pageIndisponible);
}
