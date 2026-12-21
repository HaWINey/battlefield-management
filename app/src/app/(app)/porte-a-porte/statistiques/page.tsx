/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.5, §11 ; chantier F) — /porte-a-porte/statistiques (ADMIN, OFFICE) :
 * tableau des KPI par vendeur, territoire, jour ou heure, et graphique par heure (GET /api/pap/stats).
 */
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { listerTerritoires } from "@/lib/pap/territoires";
import { listerVendeurs } from "@/lib/pap/vendeurs";
import { PosteStats } from "@/components/pap/gestion/poste-stats";

export const metadata = { title: "Statistiques | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageStatsPap() {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [vendeurs, territoires] = await Promise.all([listerVendeurs(orgId), listerTerritoires(orgId, { inclureInactifs: true })]);
  return (
    <div>
      <PageHeader eyebrow="Porte-à-porte" title="Statistiques" description="Portes par heure, contact, RDV pour 100 portes, présence, ventes, revenu par porte et coût par RDV — et les meilleures heures." />
      <PosteStats vendeurs={vendeurs.map((v) => ({ id: v.id, nom: v.nom }))} territoires={territoires.map((t) => ({ id: t.id, nom: t.nom }))} />
    </div>
  );
}
