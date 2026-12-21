import { PrismaClient } from "@prisma/client";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { CHART_ACCOUNTS, TAX_CODES } from "../src/lib/accounting/chart";

// Multi-entreprise (étape 7, lot 3) : la comptabilité est par organisation → celle de Exemple.
const organizationId = ORG_OPERATEUR_ID;
const prisma = prismaPourOrg(new PrismaClient(), organizationId);

async function main() {
  // 1) Plan comptable (idempotent par numéro).
  for (const a of CHART_ACCOUNTS) {
    const data = {
      nom: a.nom,
      type: a.type,
      sousType: a.sousType,
      soldeNormal: a.soldeNormal,
      actif: a.actif ?? true,
    };
    await prisma.account.upsert({
      where: { organizationId_numero: { organizationId, numero: a.numero } },
      update: data,
      create: { organizationId, numero: a.numero, ...data },
    });
  }

  // 2) Codes de taxe + mappage des comptes (idempotent par code).
  const accounts = await prisma.account.findMany({ select: { id: true, numero: true } });
  const byNum = new Map(accounts.map((a) => [a.numero, a.id]));
  const link = (n?: string) => (n ? byNum.get(n) ?? null : null);

  for (const t of TAX_CODES) {
    const data = {
      nom: t.nom,
      tauxTps: t.tauxTps,
      tauxTvq: t.tauxTvq,
      compteTpsAPercevoirId: link(t.compteTpsAPercevoir),
      compteTpsCtiId: link(t.compteTpsCti),
      compteTvqAPercevoirId: link(t.compteTvqAPercevoir),
      compteTvqRtiId: link(t.compteTvqRti),
    };
    await prisma.taxCode.upsert({
      where: { organizationId_code: { organizationId, code: t.code } },
      update: data,
      create: { organizationId, code: t.code, ...data },
    });
  }

  // 3) Compteur de séquence des écritures (créé seulement s'il n'existe pas).
  await prisma.acctSequence.upsert({
    where: { organizationId_key: { organizationId, key: "journal" } },
    update: {},
    create: { organizationId, key: "journal", value: 0 },
  });

  const nbComptes = await prisma.account.count();
  const nbTaxes = await prisma.taxCode.count();
  console.log(`✓ Plan comptable : ${nbComptes} comptes, ${nbTaxes} codes de taxe. Séquence « journal » prête.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
