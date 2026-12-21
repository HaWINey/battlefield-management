import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { StatsReferencement } from "../../marketing-analyse/stats-referencement";

export const dynamic = "force-dynamic";

// Analyse complète de la campagne de référencement. Marketing & analyse n'en
// montre qu'un résumé cliquable qui mène ici (demande de l'admin, 2026-11-06).
export default async function StatistiquesReferencementPage() {
  await requireRole("ADMIN", "OFFICE");
  return (
    <div className="space-y-6">
      <Link href="/marketing-analyse" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> Marketing &amp; analyse
      </Link>
      <PageHeader
        title="Campagne de référencement"
        description="Analyse complète : entonnoir, ententes, canaux, types de partenaires et envois par jour."
      />
      <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement des statistiques du référencement…</p>}>
        <StatsReferencement />
      </Suspense>
    </div>
  );
}
