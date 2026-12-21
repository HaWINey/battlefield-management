/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7, §7 règles 2 et 3) — /porte-a-porte/commissions (ADMIN, OFFICE ;
 * approuver, payer et forcer = ADMIN). Liste filtrable, totaux par statut, sélection multiple, rapport de paie CSV.
 * Garde de la fonction porte_a_porte : layout de /porte-a-porte.
 */
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { listerCommissions } from "@/lib/pap/commissions";
import { listerVendeurs } from "@/lib/pap/vendeurs";
import { soumissionsSansCommission } from "@/lib/pap/motivation-donnees";
import { jourQuebec, bornesPeriode } from "@/lib/pap/motivation";
import { CommissionsGestion } from "@/components/pap/motivation/commissions-gestion";

export const metadata = { title: "Commissions | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageCommissions() {
  const user = await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [commissions, vendeurs, sansCommission] = await Promise.all([listerCommissions(orgId), listerVendeurs(orgId), soumissionsSansCommission(orgId)]);
  const somme = (statuts: string[]) => Math.round(commissions.filter((c) => statuts.includes(c.statut)).reduce((s, c) => s + c.montant * 100, 0)) / 100;
  const mois = jourQuebec(new Date()).slice(0, 7);
  const payeesMois = Math.round(commissions.filter((c) => c.statut === "PAYEE" && c.payeeLe && jourQuebec(new Date(c.payeeLe)).startsWith(mois)).reduce((s, c) => s + c.montant * 100, 0)) / 100;
  const nb = (s: string) => commissions.filter((c) => c.statut === s).length;
  const mois2 = bornesPeriode("MOIS", new Date());

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Porte-à-porte"
        title="Commissions"
        description="Calculée à la signature, due quand le contrat est payé au complet, puis approuvée et versée avec la paie."
        stats={[
          { label: "En attente du client", valeur: somme(["CALCULEE"]), format: "cad", detail: `${nb("CALCULEE")} commission(s)` },
          { label: "Dues à approuver", valeur: somme(["DUE"]), format: "cad", detail: `${nb("DUE")} commission(s)`, alerte: nb("DUE") > 0 },
          { label: "Approuvées à payer", valeur: somme(["APPROUVEE"]), format: "cad", detail: `${nb("APPROUVEE")} commission(s)` },
          { label: "Payées ce mois-ci", valeur: payeesMois, format: "cad", positif: true },
        ]}
      />
      <CommissionsGestion
        commissions={commissions}
        vendeurs={vendeurs.map((v) => ({ id: v.id, nom: v.nom, actif: v.actif }))}
        sansCommission={sansCommission}
        admin={user.role === "ADMIN" || user.role === "SUPERADMIN"}
        periodeDefaut={{ debut: mois2.debut, fin: jourQuebec(new Date()) }}
      />
    </div>
  );
}
