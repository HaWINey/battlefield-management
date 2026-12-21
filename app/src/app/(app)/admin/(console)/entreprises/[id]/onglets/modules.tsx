import Link from "next/link";
import { etatAcces } from "@/lib/acces/vue";
import type { PropsOnglet } from "./index";

/** Onglet « Accès aux modules » (T13.3) : résumé, et la grille complète sur /admin/organisations/[id]/acces. */
export async function OngletModules({ organizationId }: PropsOnglet) {
  const e = await etatAcces(organizationId);
  const fonctions = e.fonctions;
  const actives = fonctions.filter((f) => f.effective).length;
  const surchargees = fonctions.filter((f) => f.surchargee).length;
  return (
    <div className="space-y-2 text-sm">
      <p>Plan : <strong>{e.plan.nom}</strong> · {actives} / {fonctions.length} fonctions incluses · {surchargees} surcharge(s).</p>
      <Link className="underline" href={`/admin/organisations/${organizationId}/acces`}>Modifier l&apos;accès aux modules</Link>
    </div>
  );
}
