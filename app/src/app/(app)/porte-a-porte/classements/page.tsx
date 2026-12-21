/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.1, T7.2) — /porte-a-porte/classements (ADMIN, OFFICE ; objectifs et
 * compétitions modifiables par ADMIN) : classements du jour, de la semaine et du mois (portes, contacts, RDV, ventes),
 * objectifs avec barre de progression, compétitions avec classement en direct, badges, fil des victoires (7 jours).
 * Garde de la fonction porte_a_porte : layout de /porte-a-porte.
 */
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { tableauMotivation } from "@/lib/pap/motivation-donnees";
import { ClassementsVue } from "@/components/pap/motivation/classements-vue";

export const metadata = { title: "Classements | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageClassements() {
  const user = await requireRole("ADMIN", "OFFICE");
  const tableau = await tableauMotivation(await getOrgId());
  const semaine = tableau.periodes.find((p) => p.periode === "SEMAINE")!;
  const jour = tableau.periodes.find((p) => p.periode === "JOUR")!;
  const total = (p: typeof jour, m: "PORTES" | "RDV" | "VENTES") => p.classements[m].reduce((s, l) => s + l.valeur, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Porte-à-porte"
        title="Classements et objectifs"
        description="Qui mène aujourd'hui, cette semaine et ce mois-ci, les objectifs de l'équipe et les compétitions en cours."
        stats={[
          { label: "Portes aujourd'hui", valeur: total(jour, "PORTES") },
          { label: "RDV aujourd'hui", valeur: total(jour, "RDV"), positif: total(jour, "RDV") > 0 },
          { label: "RDV cette semaine", valeur: total(semaine, "RDV") },
          { label: "Ventes cette semaine", valeur: total(semaine, "VENTES"), positif: total(semaine, "VENTES") > 0 },
        ]}
      >
        <Button asChild variant="outline"><Link href="/porte-a-porte/tv">Mode TV</Link></Button>
      </PageHeader>
      <ClassementsVue tableau={tableau} admin={user.role === "ADMIN" || user.role === "SUPERADMIN"} />
    </div>
  );
}
