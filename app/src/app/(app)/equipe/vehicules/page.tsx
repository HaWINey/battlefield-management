import Link from "next/link";
import { Settings } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { TableauFlotte } from "./tableau-flotte";
import { VerificationsManquantes } from "@/components/flotte/verifications-manquantes";

export const dynamic = "force-dynamic";
export const metadata = { title: "Flotte" };

/** Page « Flotte » (bureau) : tous les véhicules avec entretien dû, odomètre, équipement et les colonnes des autres étapes. */
export default async function FlottePage() {
  const user = await requireRole("ADMIN", "OFFICE");
  return (
    <div>
      <PageHeader title="Flotte" description="Camions, remorques et équipement : fiche technique, entretiens et équipement de bord">
        <Link href="/equipe/vehicules/reglages" className="inline-flex min-h-10 items-center gap-1 rounded-md border px-3 text-sm font-medium hover:bg-muted">
          <Settings className="h-4 w-4" /> Réglages
        </Link>
      </PageHeader>
      {/* Étape b : vérifications hebdomadaires manquantes cette semaine (rien si tout est fait) */}
      <VerificationsManquantes className="mb-4" />
      <TableauFlotte role={user.role} />
    </div>
  );
}
