// Types de travaux des leads (plan 18 « Porte-à-porte », ticket T1.6) : libellé, couleur, pictogramme, ordre, actif,
// mots-clés du classement automatique. Réservé à l'ADMIN (et au SUPERADMIN), sous la fonction « crm ».
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { categoriesDe } from "@/lib/leads/categorie";
import { ReglageTypesTravaux } from "@/components/leads/pastille-type-reglages";

export default async function SectionTypesTravaux() {
  await requireRole("SUPERADMIN", "ADMIN");
  const types = await categoriesDe(await getOrgId());
  return (
    <div className="max-w-3xl">
      <ReglageTypesTravaux types={types.map((t) => ({ ...t, icone: t.icone ?? null }))} />
    </div>
  );
}
