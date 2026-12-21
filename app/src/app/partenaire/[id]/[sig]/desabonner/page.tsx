import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { verifierPartenaire } from "@/lib/partenaires/liens";
import { CadrePartenaire } from "../../../cadre";
import { DesabonnerForm } from "./desabonner-form";
import { getIdentite } from "@/lib/organisation/parametres";
import { pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";

/** Désabonnement (LCAP) : afficher la page ne change rien, le bouton confirme. */
async function PartenaireDesabonnerPageOrg({ params }: { params: { id: string; sig: string } }) {
  const identite = await getIdentite();
  if (!verifierPartenaire(params.id, params.sig)) notFound();
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: params.id }, select: { emailOptOut: true } });

  return (
    <CadrePartenaire identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Se désabonner</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Vous ne recevrez plus aucun courriel de {identite.nom} à cette adresse.
        </p>
        <div className="mt-6">
          <DesabonnerForm id={params.id} sig={params.sig} dejaFait={!r || r.emailOptOut} />
        </div>
      </section>
    </CadrePartenaire>
  );
}

export default async function PartenaireDesabonnerPage(a0: Parameters<typeof PartenaireDesabonnerPageOrg>[0]) {
  return pageDeLigne("Referrer", "id", a0.params.id, () => PartenaireDesabonnerPageOrg(a0), pageIndisponible);
}
