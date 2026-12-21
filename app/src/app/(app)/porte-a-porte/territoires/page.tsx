/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, T3.2, §9 iPad ; chantier F) — /porte-a-porte/territoires (ADMIN,
 * OFFICE) : dessiner, modifier, couvrir, assigner (glisser-déposer) et découper les territoires.
 */
import { MapPinned, Percent, UserCheck } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { listerTerritoires } from "@/lib/pap/territoires";
import { listerVendeurs } from "@/lib/pap/vendeurs";
import { statutsDe } from "@/lib/pap/statuts";
import { PosteTerritoires } from "@/components/pap/gestion/poste-territoires";

export const metadata = { title: "Territoires | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageTerritoires() {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [territoires, vendeurs, statuts] = await Promise.all([listerTerritoires(orgId, { inclureInactifs: true }), listerVendeurs(orgId), statutsDe(orgId, true)]);
  const actifs = territoires.filter((t) => t.actif);
  const portes = actifs.reduce((s, t) => s + t.nbPortes, 0);
  const cognees = actifs.reduce((s, t) => s + t.nbCognees, 0);
  return (
    <div>
      <PageHeader
        eyebrow="Porte-à-porte"
        title="Territoires"
        description="Dessinez au doigt, à l'Apple Pencil ou à la souris ; glissez un territoire sur un vendeur pour le lui assigner."
        stats={[
          { label: "Territoires actifs", valeur: actifs.length, icone: <MapPinned />, detail: `${actifs.filter((t) => t.vendeurs.length === 0).length} sans vendeur`, alerte: actifs.some((t) => t.vendeurs.length === 0) },
          { label: "Couverture", valeur: portes ? Math.round((cognees / portes) * 100) : 0, format: "pct", icone: <Percent />, detail: `${cognees} / ${portes} portes` },
          { label: "Vendeurs actifs", valeur: vendeurs.filter((v) => v.actif).length, icone: <UserCheck /> },
        ]}
      />
      <PosteTerritoires
        territoires={territoires}
        vendeurs={vendeurs.map((v) => ({ id: v.id, nom: v.nom, actif: v.actif }))}
        statuts={statuts.map((s) => ({ code: s.code, libelle: s.libelle, couleur: s.couleur }))}
      />
    </div>
  );
}
