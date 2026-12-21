import Link from "next/link";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { entonnoirLeads } from "@/lib/leads/historique-etapes";
import { CarteParSource, CartesEntonnoir } from "./cartes";

export const dynamic = "force-dynamic";

const PERIODES = [
  { cle: "30", libelle: "30 jours", jours: 30 },
  { cle: "90", libelle: "90 jours", jours: 90 },
  { cle: "365", libelle: "12 mois", jours: 365 },
] as const;

/** Après-vente lot A : entonnoir des leads (jusqu'où ils se rendent), temps par étape, raisons de perte, sources. */
export default async function EntonnoirPage({ searchParams }: { searchParams: { periode?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const periode = PERIODES.find((p) => p.cle === searchParams.periode) ?? PERIODES[1];
  const depuis = new Date(Date.now() - periode.jours * 86_400_000);
  const e = await entonnoirLeads(depuis);
  const gagnes = e.marches[e.marches.length - 1];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Entonnoir des leads"
        description={`Leads reçus dans les ${periode.libelle} : jusqu'où ils se rendent, combien de temps dans chaque étape, et pourquoi on les perd.`}
        stats={[
          { label: "Leads reçus", valeur: e.total },
          { label: "Gagnés", valeur: gagnes.nombre, detail: `${gagnes.pctDuTotal.toLocaleString("fr-CA")} % des leads`, positif: true },
          { label: "Perdus", valeur: e.perdus },
        ]}
      >
        <div className="flex gap-1 rounded-md border bg-background/60 p-0.5 text-sm">
          {PERIODES.map((p) => (
            <Link key={p.cle} href={`/leads/entonnoir?periode=${p.cle}`} className={`rounded px-2.5 py-1 ${p.cle === periode.cle ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`}>{p.libelle}</Link>
          ))}
        </div>
      </PageHeader>

      <CartesEntonnoir e={e} />
      <CarteParSource e={e} />
    </div>
  );
}
