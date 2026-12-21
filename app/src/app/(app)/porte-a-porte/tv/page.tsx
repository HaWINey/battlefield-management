/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, §9 iPad, T7.1) — mode TV /porte-a-porte/tv (ADMIN, OFFICE) : plein écran,
 * gros caractères, sans menus (couvre la mise en page du CRM), classements du jour et de la semaine, compétition en
 * cours et fil des victoires, rafraîchi toutes les 30 s. Pensé pour l'AirPlay depuis l'iPad.
 */
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import { tableauTv } from "@/lib/pap/motivation-donnees";
import { ModeTv } from "@/components/pap/motivation/mode-tv";

export const metadata = { title: "Mode TV | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageTv() {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [initial, identite] = await Promise.all([tableauTv(orgId), getIdentite()]);
  return <ModeTv initial={initial} nom={identite.nom} />;
}
