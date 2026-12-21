import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Calculateur } from "./calculateur";

/**
 * Calculateur de vrac (lot 9, L9-03 première vague) : calcul instantané dans le navigateur (lib/terrassement/vrac.ts,
 * module pur), rien n'est enregistré. Mêmes rôles que l'estimateur. Pont MCP : terrassement.calculerVrac.
 */
export default async function CalculateurVracPage() {
  await requireRole("ADMIN", "OFFICE");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Calculateur de vrac"
        eyebrow="Terrassement"
        description="Volume en place, foisonné et compacté, tonnes et voyages de camion. Rien n'est enregistré."
      />
      <Calculateur />
    </div>
  );
}
