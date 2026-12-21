import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { verifierPartenaire } from "@/lib/partenaires/liens";
import { destinataire, salutation } from "@/lib/partenaires/gabarits";
import { CadrePartenaire } from "../../cadre";
import { InteretForm } from "./interet-form";
import { getIdentite } from "@/lib/organisation/parametres";
import { pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";

/**
 * Page publique « Ça m'intéresse » (lien des courriels de suivi partenaire).
 * Afficher la page ne change RIEN : seul le bouton confirme (les antivirus de
 * messagerie ouvrent les liens tout seuls).
 */
async function PartenaireInteretPageOrg({ params }: { params: { id: string; sig: string } }) {
  const identite = await getIdentite();
  if (!verifierPartenaire(params.id, params.sig)) notFound();
  // Page PUBLIQUE : seulement ce qui est affiché (jamais notes, commission…).
  const r = await (await prismaOrg()).db.referrer.findUnique({
    where: { id: params.id },
    select: { nom: true, agence: true, googlePlaceId: true, interesseAt: true },
  });
  if (!r) notFound();

  return (
    <CadrePartenaire identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Un partenariat avec {identite.nom}</h1>
        <p className="mt-3 text-sm text-muted-foreground">{salutation(destinataire(r).nom)}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Merci de votre intérêt! Confirmez ci-dessous et nous vous contacterons pour en discuter. Vous pouvez laisser un
          mot ou un numéro où vous joindre, c&apos;est facultatif.
        </p>
        <div className="mt-6">
          <InteretForm id={params.id} sig={params.sig} dejaConfirme={!!r.interesseAt} />
        </div>
      </section>
    </CadrePartenaire>
  );
}

export default async function PartenaireInteretPage(a0: Parameters<typeof PartenaireInteretPageOrg>[0]) {
  return pageDeLigne("Referrer", "id", a0.params.id, () => PartenaireInteretPageOrg(a0), pageIndisponible);
}
