import { PrismaClient, Prisma } from "@prisma/client";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { postEntryTx, PostingError } from "../src/lib/accounting/posting";
import { parseBankCsv } from "../src/lib/accounting/bank";

// Multi-entreprise (étape 7, lot 3) : la comptabilité est par organisation → celle de Exemple.
const organizationId = ORG_OPERATEUR_ID;
const prisma = prismaPourOrg(new PrismaClient(), organizationId);
const sentinel = new Error("__ROLLBACK__");
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = "") => { if (c) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.error(`  ✗ ÉCHEC : ${n} ${d}`); } };

async function main() {
  // ── [1] Clôture de période ─────────────────────────────────────────────────
  console.log("\n[1] Clôture de période");
  const a1000 = await prisma.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "1000" } } });
  const a4000 = await prisma.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "4000" } } });
  const lignes = [{ accountId: a1000.id, debit: "100.00" }, { accountId: a4000.id, credit: "100.00" }];

  // post APRÈS la clôture → OK
  try {
    await prisma.$transaction(async (tx) => {
      await tx.periodClosing.create({ data: { organizationId, dateCloture: new Date("2026-06-30T23:59:59") } });
      const e = await postEntryTx(tx, { date: new Date("2026-07-15"), description: "Après clôture", sourceType: "MANUEL", lignes });
      ok("écriture datée après la clôture acceptée", /^EJ-/.test(e.numero));
      throw sentinel;
    });
  } catch (e) { if (e !== sentinel) throw e; }

  // post DANS la période fermée → REJETÉ
  let blocked = false;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.periodClosing.create({ data: { organizationId, dateCloture: new Date("2026-06-30T23:59:59") } });
      await postEntryTx(tx, { date: new Date("2026-06-15"), description: "Dans période fermée", sourceType: "MANUEL", lignes });
    });
  } catch (e) {
    if (e instanceof PostingError && /Période fermée/.test(e.message)) blocked = true; else throw e;
  }
  ok("écriture dans une période fermée REJETÉE", blocked);

  // ── [2] Parsing relevé bancaire ────────────────────────────────────────────
  console.log("\n[2] Import relevé CSV");
  const csv = `Date,Description,Montant
2026-06-01,Dépôt client,1149.75
2026-06-03,Essence,-85.40
01/06/2026;"Frais bancaires";-12,50`;
  const parsed = parseBankCsv(csv);
  ok("3 transactions parsées (en-tête ignoré)", parsed.length === 3, `(${parsed.length})`);
  ok("dépôt +1149,75", parsed[0]?.montant === 1149.75);
  ok("retrait −85,40", parsed[1]?.montant === -85.40);
  ok("date DD/MM/YYYY + virgule décimale (−12,50)", parsed[2]?.montant === -12.5 && parsed[2]?.date.getMonth() === 5);

  console.log(`\n────────────\nRésultat : ${pass} réussis, ${fail} échoués.`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
