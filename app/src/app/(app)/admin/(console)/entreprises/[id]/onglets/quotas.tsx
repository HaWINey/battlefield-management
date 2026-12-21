import Link from "next/link";
import type { PropsOnglet } from "./index";

/** Onglet « Quotas » (T13.4) : la page complète est /admin/organisations/[id]/quotas. */
export async function OngletQuotas({ organizationId }: PropsOnglet) {
  return (
    <div className="space-y-2 text-sm">
      <p>Stockage, IA, scraping, courriels, textos et utilisateurs : limites du plan, surcharges et utilisation.</p>
      <Link className="underline" href={`/admin/organisations/${organizationId}/quotas`}>Voir et modifier les quotas</Link>
    </div>
  );
}
