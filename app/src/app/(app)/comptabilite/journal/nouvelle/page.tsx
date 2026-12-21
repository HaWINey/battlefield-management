import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { trimestresTaxes } from "@/lib/accounting/tableau-bord";
import { estCarteCredit, estTresorerie } from "@/lib/accounting/operations";
import { aujourdhuiQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { OperationsForm, type OngletOperation, type TrimestreRemise } from "./operations-form";

type Db = Parameters<typeof trimestresTaxes>[0];

/** Nouvelle écriture ou opération courante (lot 6, L6-08) : remise TPS/TVQ, transfert, paiement de carte, écriture libre. */
export default async function NouvelleOperationPage({ searchParams }: { searchParams: { op?: string; periode?: string } }) {
  await requireComptabilite();
  const db = prismaPourOrg(prisma, await getOrgId());
  const comptes = await db.account.findMany({
    where: { actif: true },
    orderBy: { numero: "asc" },
    select: { id: true, numero: true, nom: true, type: true, sousType: true },
  });

  // Trimestres terminés des deux dernières années (pré-remplissage de la remise), avec la remise déjà enregistrée.
  const annee = partiesQuebec(new Date()).annee;
  const ts = [...(await trimestresTaxes(db as unknown as Db, annee - 1)), ...(await trimestresTaxes(db as unknown as Db, annee))]
    .filter((t) => t.etat === "a_produire" || t.etat === "passee");
  const remises = await db.journalEntry.findMany({
    where: { sourceType: "REMISE_TAXES", statut: "COMPTABILISE", reversalOfId: null, reversedBy: null, sourceId: { in: ts.map((t) => `${t.annee}-T${t.numero}`) } },
    select: { sourceId: true, numero: true },
  });
  const deja = new Map(remises.map((r) => [r.sourceId, r.numero]));
  const trimestres: TrimestreRemise[] = ts.reverse().map((t) => {
    const periode = `${t.annee}-T${t.numero}`;
    return { periode, label: t.label, au: t.au, tpsPercue: t.tpsPercue, cti: t.cti, tvqPercue: t.tvqPercue, rti: t.rti, aRemettre: t.aRemettre, dejaRemise: deja.get(periode) ?? null };
  });

  const ongletsValides: OngletOperation[] = ["remise", "transfert", "carte", "manuelle"];
  const onglet = (ongletsValides as string[]).includes(searchParams.op ?? "") ? (searchParams.op as OngletOperation) : "manuelle";

  return (
    <div>
      <PageHeader
        title="Nouvelle écriture"
        description="Remise TPS/TVQ, transfert entre comptes, paiement de carte de crédit ou écriture libre au journal. Écritures de livres seulement : aucun argent ne bouge à la banque."
      />
      <ComptabiliteNav />
      <OperationsForm
        ongletInitial={onglet}
        periodeInitiale={searchParams.periode ?? null}
        aujourdhui={aujourdhuiQuebec()}
        comptes={comptes.map((c) => ({ id: c.id, libelle: `${c.numero} — ${c.nom}`, numero: c.numero }))}
        tresorerie={comptes.filter(estTresorerie).map((c) => ({ id: c.id, libelle: `${c.numero} — ${c.nom}`, numero: c.numero }))}
        cartes={comptes.filter(estCarteCredit).map((c) => ({ id: c.id, libelle: `${c.numero} — ${c.nom}`, numero: c.numero }))}
        trimestres={trimestres}
      />
    </div>
  );
}
