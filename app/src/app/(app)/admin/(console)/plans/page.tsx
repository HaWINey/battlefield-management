import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { CLES_FONCTIONS, CLES_LIMITES, FEATURES, LIMITES } from "@/lib/acces/fonctions";
import { FormulairePlan, type PlanVue } from "./formulaire";

export const dynamic = "force-dynamic";

const obj = <T,>(v: unknown): Record<string, T> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {});

/** Plans de la plateforme (module 13 §3 « Plans », §4) — console de la plateforme seulement. */
export default async function PlansPage() {
  await exigerConsole(); // console de la plateforme (SUPER_ADMIN, 2FA, 8 h)
  const plans = await prisma.plan.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { organizations: true } } } });
  const fonctions = CLES_FONCTIONS.map((c) => ({ cle: c, libelle: FEATURES[c].libelle, categorie: FEATURES[c].categorie }));
  const limites = CLES_LIMITES.map((c) => ({ cle: c, libelle: LIMITES[c].libelle, unite: LIMITES[c].unite, plafond: LIMITES[c].plafond }));
  const vues: PlanVue[] = plans.map((p) => ({
    id: p.id, code: p.code, nom: p.nom, description: p.description, illimite: p.illimite, actif: p.actif,
    features: obj<boolean>(p.features), limites: obj<number | null>(p.limites), organisations: p._count.organizations,
  }));
  return (
    <div className="space-y-8">
      <PageHeader title="Plans" description="Fonctions incluses et limites par plan. Une entreprise peut avoir des surcharges (fiche entreprise → Accès aux modules, Quotas)." />
      {vues.map((p) => (
        <section key={p.id} className="space-y-2 rounded-md border p-4">
          <h2 className="text-base font-medium">
            {p.code} — {p.nom} <span className="text-sm text-muted-foreground">· {p.organisations} entreprise{p.organisations > 1 ? "s" : ""}{p.actif ? "" : " · inactif"}</span>
          </h2>
          <FormulairePlan plan={p} fonctions={fonctions} limites={limites} />
        </section>
      ))}
      <section className="space-y-2 rounded-md border p-4">
        <h2 className="text-base font-medium">Nouveau plan</h2>
        <FormulairePlan
          plan={{ id: null, code: "", nom: "", description: null, illimite: false, actif: true, features: {}, limites: Object.fromEntries(CLES_LIMITES.map((c) => [c, LIMITES[c].defautBeta])), organisations: 0 }}
          fonctions={fonctions}
          limites={limites}
        />
      </section>
    </div>
  );
}
