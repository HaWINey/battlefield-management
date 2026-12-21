import { journal } from "@/lib/journal";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { PERMIS, champsParDefaut, remplirEntente, verifierSignatureEntente } from "@/lib/partenaires/entente";
import { lienReferer } from "@/lib/partenaires/reference";
import { CadrePartenaire } from "../../../cadre";
import { DocumentEntente } from "../../document";
import { BoutonImprimer } from "../../imprimer";
import { SignatureEntenteForm } from "./signature-form";
import { getIdentite } from "@/lib/organisation/parametres";
import { identiteDeLigne, pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { id: string; sig: string } }): Promise<Metadata> {
  const identite = await identiteDeLigne("EntentePartenaire", "id", params.id, verifierSignatureEntente(params.id, params.sig));
  return { title: identite ? `Entente de référencement — ${identite.nom}` : "Entente de référencement", robots: { index: false, follow: false } };
}

const ID_IFRAME = "document-entente";
const dateLongue = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" }).format(d);

/**
 * Page PUBLIQUE de signature d'une entente de référencement (lien signé HMAC du courriel).
 * Afficher la page ne change rien : seule la soumission du formulaire signe.
 */
async function EntentePartenairePageOrg({ params }: { params: { id: string; sig: string } }) {
  const identite = await getIdentite();
  if (!verifierSignatureEntente(params.id, params.sig)) notFound();
  const ent = await (await prismaOrg()).db.ententePartenaire.findUnique({
    where: { id: params.id },
    include: { referrer: { select: { nom: true, agence: true, type: true, phone: true, email: true } } },
  });
  if (!ent) notFound();

  if (ent.statut === "ANNULEE") {
    return (
      <CadrePartenaire identite={identite}>
        <section className="rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-bold tracking-tight">Cette entente n&apos;est plus active</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Ce lien a été remplacé ou annulé. Pour recevoir une nouvelle entente, répondez simplement au courriel de
            {(identite.representant ?? identite.nom).split(" ")[0]} ou écrivez-nous : nous vous l&apos;enverrons avec plaisir.
          </p>
        </section>
      </CadrePartenaire>
    );
  }

  if (ent.statut === "SIGNEE") {
    return (
      <CadrePartenaire large identite={identite}>
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                ✓ Entente signée{ent.signeeAt ? ` le ${dateLongue(ent.signeeAt)}` : ""}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Merci et bienvenue parmi nos partenaires! Pour nous référer un client, utilisez le bouton « Référer un client » :
                ses coordonnées et son consentement (annexe A) se remplissent en ligne.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={lienReferer(ent.referrerId)} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground" data-referer-client>
              Référer un client
            </a>
            {ent.htmlSigne && <BoutonImprimer iframeId={ID_IFRAME} />}
          </div>
        </section>
        {ent.htmlSigne && <DocumentEntente id={ID_IFRAME} html={ent.htmlSigne} titre="Entente de référencement signée" />}
      </CadrePartenaire>
    );
  }

  if (ent.statut !== "ENVOYEE") notFound();

  const defaut = champsParDefaut(ent.referrer);
  let apercu: string;
  try {
    apercu = remplirEntente(ent.modele, defaut, { titreType: ent.referrer.type, envoyeeAt: ent.envoyeeAt, identite });
  } catch (e) {
    journal.error("[entente] aperçu:", (e as Error).message);
    notFound();
  }
  const permis = PERMIS[ent.modele] ?? { libelle: "Permis ou n° d'entreprise (s'il y a lieu)", requis: false };

  return (
    <CadrePartenaire large identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Notre entente de référencement</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Voici l&apos;entente proposée par {identite.representant ?? identite.nom}, de {identite.nom}. Elle est déjà remplie à votre nom :
          lisez-la, complétez vos coordonnées professionnelles plus bas, puis signez au doigt ou à la souris. Ça prend
          environ 2 minutes et vous en recevrez une copie par courriel.
        </p>
      </section>
      <DocumentEntente id={ID_IFRAME} html={apercu} titre="Aperçu de l'entente de référencement" />
      <SignatureEntenteForm
        ententeId={ent.id}
        sig={params.sig}
        defaut={defaut}
        permisLibelle={permis.libelle}
        permisRequis={permis.requis}
      />
    </CadrePartenaire>
  );
}

export default async function EntentePartenairePage(a0: Parameters<typeof EntentePartenairePageOrg>[0]) {
  return pageDeLigne("EntentePartenaire", "id", a0.params.id, () => EntentePartenairePageOrg(a0), pageIndisponible);
}
