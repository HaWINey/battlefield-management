import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { PageHeader } from "@/components/page-header";
import { listerAppareils } from "@/lib/kiosque/appareil";
import { GestionKiosques, type AppareilLigne } from "./gestion-kiosques";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kiosques de pointage" };

/** L5-08 : tablettes de pointage appairées (ADMIN). La tablette pointe par NIP sur /borne, sans session de bureau. */
export default async function KiosquesPage() {
  await requireRole("ADMIN");
  const { db, orgId } = await prismaOrg();
  const appareils: AppareilLigne[] = (await listerAppareils(db, orgId)).map((a) => ({
    id: a.id,
    nom: a.nom,
    appaire: a.appaire,
    appaireLe: a.appaireLe?.toISOString() ?? null,
    derniereUtilisation: a.derniereUtilisation?.toISOString() ?? null,
    codeEnAttenteJusqua: a.codeEnAttenteJusqua?.toISOString() ?? null,
    revoqueLe: a.revoqueLe?.toISOString() ?? null,
    appaireIp: a.appaireIp,
    appaireAgent: a.appaireAgent,
    bloque: a.bloque,
  }));
  return (
    <div>
      <PageHeader
        title="Kiosques de pointage"
        description="Une tablette dédiée pointe les employés par NIP, sans compte du bureau ouvert : elle ne voit que les prénoms des employés à NIP."
      />
      <GestionKiosques appareils={appareils} />
    </div>
  );
}
