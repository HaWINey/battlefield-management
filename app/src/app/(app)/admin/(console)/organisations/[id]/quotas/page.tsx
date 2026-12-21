import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";
import { etatAcces, formatOctets, utilisation } from "@/lib/acces/vue";
import { BoutonRecalcul, ChoixLimite } from "../acces/controles";

export const dynamic = "force-dynamic";

const fmt = (v: number | null, unite: string) => (v === null ? "aucune limite" : `${v.toLocaleString("fr-CA")} ${unite}`);

/** Onglet « Quotas et limites » de la fiche entreprise (module 13 §5, T13.4) — SUPERADMIN seulement. */
export default async function QuotasOrganisationPage({ params }: { params: { id: string } }) {
  await exigerConsole(); // console de la plateforme (SUPER_ADMIN, 2FA, 8 h)
  const org = await prisma.organization.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!org) notFound();
  const [e, u] = await Promise.all([etatAcces(params.id), utilisation(params.id)]);
  return (
    <div className="space-y-6">
      <PageHeader title={`Quotas — ${e.organisation.nom}`} description={`Plan ${e.plan.code ?? "—"}. Limites du plan, ou surcharges propres à l'entreprise. Stockage : au plus 15 Go.`} />
      <nav className="flex gap-4 text-sm">
        <Link href={`/admin/entreprises/${e.organisation.id}`} className="text-primary underline-offset-4 hover:underline">← Fiche de l&apos;entreprise</Link>
        <Link href={`/admin/organisations/${e.organisation.id}/acces`} className="text-primary underline-offset-4 hover:underline">Accès aux modules →</Link>
      </nav>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Utilisation</h2>
        <ul className="divide-y rounded-md border text-sm">
          <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-2" data-utilisation="stockage">
            <span>
              Stockage : {formatOctets(u.stockage.octets)} / {u.stockage.limiteOctets === null ? "aucune limite" : formatOctets(u.stockage.limiteOctets)}
              <span className="text-muted-foreground">{u.stockage.recalculeLe ? ` · recalculé le ${formatDateTime(u.stockage.recalculeLe)}` : " · jamais recalculé"}</span>
            </span>
            <BoutonRecalcul orgId={e.organisation.id} />
          </li>
          <li className="px-4 py-2" data-utilisation="ia">IA ce mois-ci : {u.ia.coutMoisUsd.toFixed(2)} $ US / {u.ia.budgetUsd === null ? "aucun budget" : `${u.ia.budgetUsd} $ US`}</li>
          {u.compteurs.map((c) => (
            <li key={c.cle} className="px-4 py-2" data-utilisation={c.cle}>
              {c.libelle} : {c.limite === null ? "non compté (aucune limite)" : `${c.valeur} / ${c.limite}`}
            </li>
          ))}
          <li className="px-4 py-2" data-utilisation="utilisateurs">Utilisateurs actifs : {u.utilisateurs.actifs} / {u.utilisateurs.limite ?? "aucune limite"}</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Limites</h2>
        <ul className="divide-y rounded-md border">
          {e.limites.map((l) => (
            <li key={l.cle} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" data-limite={l.cle}>
              <div className="space-y-0.5">
                <div><span className="font-medium">{l.libelle}</span> <span className="font-mono text-xs text-muted-foreground">{l.cle}</span></div>
                <div className="text-xs">
                  {fmt(l.effective, l.unite)}
                  <span className="text-muted-foreground">
                    {l.surchargee ? ` · surchargée (plan : ${fmt(l.duPlan, l.unite)})${l.motif ? ` — ${l.motif}` : ""}` : " · héritée du plan"}
                    {l.plafond !== null ? ` · plafond absolu ${l.plafond} ${l.unite}` : ""}
                  </span>
                </div>
              </div>
              <ChoixLimite orgId={e.organisation.id} cle={l.cle} surchargee={l.surchargee} effective={l.effective} plafond={l.plafond} motif={l.motif} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
