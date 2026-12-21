import Link from "next/link";
import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { PageHeader } from "@/components/page-header";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { groupesBanqueAClasser } from "../classement-actions";
import { ClasserPanel } from "./classer-panel";

export const dynamic = "force-dynamic";

/** Plan 20 phase 3 : transactions à classer, regroupées par marchand — une décision par groupe. */
export default async function ClasserPage() {
  await requireComptabilite();
  const r = await groupesBanqueAClasser();
  if (!r.ok) return <p className="py-16 text-center text-sm text-muted-foreground">{r.error}</p>;
  const orgId = await getOrgId();
  // Exemple (opératrice) : textes d'origine ; autre entreprise : « l'entreprise » (audit 2e organisation, F14).
  const operatrice = orgId === ORG_OPERATEUR_ID;
  const db = prismaPourOrg(prisma, orgId);
  const comptes = await db.account.findMany({ where: { type: "CHARGES", actif: true }, select: { id: true, numero: true, nom: true }, orderBy: { numero: "asc" } });
  const numeroVersId = Object.fromEntries(comptes.map((c) => [c.numero, c.id]));
  const total = r.groupes.reduce((s, g) => s + g.n, 0);
  const inconnus = r.groupes.filter((g) => g.raison === "marchand inconnu");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Classer les transactions"
        description={`Une décision par marchand : dépense de ${operatrice ? "Exemple" : "l'entreprise"} (compte et taxes) ou personnel (aucune écriture). Les reçus déjà saisis sont reliés d'office.`}
        stats={[
          { label: "Transactions à classer", valeur: total },
          { label: "Groupes", valeur: r.groupes.length },
          { label: "Marchands inconnus", valeur: inconnus.reduce((s, g) => s + g.n, 0) },
        ]}
      />
      <ComptabiliteNav />
      <p className="text-sm"><Link className="underline" href="/comptabilite/banque">← Comptes bancaires</Link></p>
      <ClasserPanel
        groupes={r.groupes}
        comptes={comptes.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))}
        numeroVersId={numeroVersId}
        nomEntreprise={operatrice ? "Exemple" : null}
      />
    </div>
  );
}
