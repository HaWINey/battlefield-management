import { Prisma, type PrismaClient } from "@prisma/client";
import { balanceVerification } from "./reports";
import { clientComptable } from "./posting";
import { prisma, sqlOrg } from "@/lib/prisma";

/**
 * Étape 0 R5 — invariants comptables : pour chaque compte, le solde recalculé directement depuis
 * JournalLine (SQL) = le solde de la balance de vérification (rapports) ; balance globale = 0.
 * Ne compte que les écritures COMPTABILISE. Utilisé par le test d'intégration et le job quotidien.
 * Étape 7 (lot 3) : par organisation (explicite, sinon celle du client enveloppé, sinon l'active).
 */
export async function verifierInvariantsComptables(dbRecu: PrismaClient, organizationId?: string) {
  const { db, organizationId: org } = await clientComptable(dbRecu, organizationId);
  // SQL brut : pose app.org_id (RLS, crm_app) quand c'est le client de l'application ; un tx/client reçu reste tel quel.
  const brut = await (dbRecu === prisma ? sqlOrg(org) : db).$queryRaw<{ accountId: string; net: Prisma.Decimal }[]>`
    SELECT l."accountId", SUM(l."debit" - l."credit") AS net
    FROM "JournalLine" l JOIN "JournalEntry" e ON e."id" = l."journalEntryId"
    WHERE e."statut" = 'COMPTABILISE' AND l."organizationId" = ${org} AND e."organizationId" = ${org}
    GROUP BY l."accountId"`;
  const comptes = await db.account.findMany({ select: { id: true, numero: true } });
  const numero = new Map(comptes.map((c) => [c.id, c.numero]));
  const bv = await balanceVerification(db, undefined, org);
  const rapport = new Map(bv.rows.map((r) => [r.numero, new Prisma.Decimal(r.debit).minus(r.credit)]));
  const ecarts: { compte: string; lignes: string; rapport: string }[] = [];
  let global = new Prisma.Decimal(0);
  for (const r of brut) {
    const net = new Prisma.Decimal(r.net);
    global = global.plus(net);
    const n = numero.get(r.accountId) ?? r.accountId;
    const rap = rapport.get(n) ?? new Prisma.Decimal(0);
    if (!net.equals(rap)) ecarts.push({ compte: n, lignes: net.toFixed(2), rapport: rap.toFixed(2) });
  }
  return { ecarts, balanceGlobale: global.toFixed(2), equilibreRapport: bv.equilibre };
}
