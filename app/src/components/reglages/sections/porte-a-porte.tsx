// Plan 18 (docs/plan/18-porte-a-porte.md, T2.7, T2.13, T3.7) — onglet Réglages → Porte-à-porte (ADMIN) : taux de
// commission (défaut et par vendeur), estimateurs des RDV, aide-mémoire, durées de purge (Loi 25), villes.
import { prisma } from "@/lib/prisma";
import { requireRole, estOperateurSession } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { lireReglagesPap } from "@/lib/pap/reglages";
import { listerVendeurs } from "@/lib/pap/vendeurs";
import { listerVilles } from "@/lib/pap/villes";
import { FormulaireReglagesPap, ListeVilles, TauxVendeurs } from "./porte-a-porte-formulaires";

export default async function SectionPorteAPorte() {
  const user = await requireRole("ADMIN");
  const orgId = await getOrgId();
  const [reglages, vendeurs, villes, membres] = await Promise.all([
    lireReglagesPap(orgId),
    listerVendeurs(orgId),
    listerVilles(),
    prisma.membership.findMany({
      where: { organizationId: orgId, actif: true, user: { active: true }, role: { in: ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET"] } },
      select: { user: { select: { id: true, name: true, email: true } } },
    }),
  ]);
  const confirmeurs = await prisma.user.findMany({ where: { id: { in: villes.map((v) => v.confirmeParId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const tauxPourcent = Math.round(reglages.taux * 1_000_000) / 10_000;
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Porte-à-porte" description="Commissions, rendez-vous, aide-mémoire, conservation des données et règles des villes." />
      <FormulaireReglagesPap
        valeurs={{ tauxPourcent, aideMemoire: reglages.aideMemoire, estimateurs: reglages.estimateurs, purge: reglages.purge }}
        personnes={membres.map((m) => ({ id: m.user.id, nom: m.user.name ?? m.user.email ?? "—" }))}
      />
      <TauxVendeurs vendeurs={vendeurs} tauxDefaut={tauxPourcent} />
      <ListeVilles
        villes={villes.map((v) => ({ ...v, confirmePar: confirmeurs.find((c) => c.id === v.confirmeParId)?.name ?? null }))}
        modifiable={user.role === "SUPERADMIN" || estOperateurSession(user)}
      />
    </div>
  );
}
