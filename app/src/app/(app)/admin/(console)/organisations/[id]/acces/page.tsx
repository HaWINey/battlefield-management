import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { CATEGORIES, etatAcces } from "@/lib/acces/vue";
import { ChoixFonction, ChoixPlan } from "./controles";

export const dynamic = "force-dynamic";

/**
 * Onglet « Accès aux modules » de la fiche entreprise (module 13 §3–§4, T13.3) — SUPERADMIN seulement.
 * Grille de toutes les fonctions : valeur héritée du plan ou surchargée (avec motif).
 */
export default async function AccesOrganisationPage({ params }: { params: { id: string } }) {
  await exigerConsole(); // console de la plateforme (SUPER_ADMIN, 2FA, 8 h)
  const org = await prisma.organization.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!org) notFound();
  const [e, plans] = await Promise.all([
    etatAcces(params.id),
    prisma.plan.findMany({ where: { actif: true }, orderBy: { code: "asc" }, select: { id: true, code: true, nom: true } }),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title={`Accès aux modules — ${e.organisation.nom}`} description="Fonctions incluses : valeur du plan, ou surcharge propre à l'entreprise. Désactiver ne supprime aucune donnée." />
      <nav className="flex gap-4 text-sm">
        <Link href={`/admin/entreprises/${e.organisation.id}`} className="text-primary underline-offset-4 hover:underline">← Fiche de l&apos;entreprise</Link>
        <Link href={`/admin/organisations/${e.organisation.id}/quotas`} className="text-primary underline-offset-4 hover:underline">Quotas et limites →</Link>
        <Link href="/admin/plans" className="text-primary underline-offset-4 hover:underline">Plans →</Link>
      </nav>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Plan</h2>
        <p className="text-sm text-muted-foreground">
          Actuel : <span className="font-medium text-foreground">{e.plan.code ?? "—"}</span> {e.plan.nom}
          {e.plan.illimite && " (illimité : toutes les fonctions, aucune limite)"}
        </p>
        <ChoixPlan orgId={e.organisation.id} planId={e.plan.id} plans={plans} />
      </section>
      {CATEGORIES.map((cat) => {
        const lignes = e.fonctions.filter((f) => f.categorie === cat);
        if (!lignes.length) return null;
        return (
          <section key={cat} className="space-y-2">
            <h2 className="text-base font-medium">{cat}</h2>
            <ul className="divide-y rounded-md border">
              {lignes.map((f) => (
                <li key={f.cle} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" data-fonction={f.cle} data-effective={f.effective ? "oui" : "non"}>
                  <div className="min-w-0 space-y-0.5">
                    <div>
                      <span className="font-medium">{f.libelle}</span>
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{f.cle}</span>
                      {f.coutVariable && <span className="ml-2 text-xs text-warning">coût variable</span>}
                      {f.aVenir && <span className="ml-2 text-xs text-muted-foreground">à venir</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{f.description}</div>
                    <div className="text-xs">
                      <span className={f.effective ? "text-success" : "text-destructive"}>{f.effective ? "Incluse" : "Non incluse"}</span>
                      <span className="text-muted-foreground">
                        {f.surchargee ? ` · surchargée (plan : ${f.duPlan ? "incluse" : "non incluse"})${f.motif ? ` — ${f.motif}` : ""}` : " · héritée du plan"}
                        {!f.effective && f.lectureSeule ? " · données en lecture seule" : ""}
                      </span>
                    </div>
                  </div>
                  <ChoixFonction orgId={e.organisation.id} cle={f.cle} surchargee={f.surchargee} effective={f.effective} motif={f.motif} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
