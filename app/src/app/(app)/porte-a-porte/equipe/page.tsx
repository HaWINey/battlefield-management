/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.4, §9 iPad ; chantier F) — /porte-a-porte/equipe (ADMIN, OFFICE) : équipe
 * en direct (GET /api/pap/equipe toutes les 15 s), positions, alertes, fil d'activité.
 */
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { listerTerritoires } from "@/lib/pap/territoires";
import { PosteEquipe } from "@/components/pap/gestion/poste-equipe";

export const metadata = { title: "Équipe | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageEquipePap() {
  await requireRole("ADMIN", "OFFICE");
  const territoires = await listerTerritoires(await getOrgId());
  return (
    <div>
      <PageHeader eyebrow="Porte-à-porte" title="Équipe en direct" description="Dernière position pendant le quart, la journée de chacun et les alertes (immobile plus de 30 min, hors de son secteur)." />
      <PosteEquipe territoires={territoires.map((t) => ({ id: t.id, nom: t.nom, couleur: t.couleur, polygone: t.polygone as GeoJSON.Polygon }))} />
    </div>
  );
}
