import { PrismaClient, Prisma } from "@prisma/client";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { validateLines, postEntryTx, reverseEntryTx, postEntry, PostingError } from "../src/lib/accounting/posting";

// Multi-entreprise (étape 7, lot 3) : la comptabilité est par organisation → celle de Exemple.
const organizationId = ORG_OPERATEUR_ID;
const prisma = prismaPourOrg(new PrismaClient(), organizationId);

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ÉCHEC : ${name}`); }
}
async function expectThrow(name: string, fn: () => unknown | Promise<unknown>, mustInclude?: string) {
  try {
    await fn();
    fail++; console.error(`  ✗ ÉCHEC : ${name} — aucune exception levée`);
  } catch (e) {
    const isPosting = e instanceof PostingError;
    const msgOk = !mustInclude || (e as Error).message.includes(mustInclude);
    if (isPosting && msgOk) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.error(`  ✗ ÉCHEC : ${name} — exception inattendue : ${(e as Error).message}`); }
  }
}

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const sentinel = new Error("__ROLLBACK__");

async function main() {
  // ── 1) Tests purs du validateur (sans base) ─────────────────────────────
  console.log("\n[1] Validation des lignes (pur)");
  const balanced = validateLines([
    { accountId: "a", debit: "115.00" },
    { accountId: "b", credit: "100.00" },
    { accountId: "c", credit: "15.00" },
  ]);
  ok("écriture équilibrée acceptée (Σdr=Σcr=115,00)",
    balanced.totalDebit.equals(D("115")) && balanced.totalCredit.equals(D("115")));

  await expectThrow("écriture déséquilibrée REJETÉE",
    () => validateLines([{ accountId: "a", debit: "100" }, { accountId: "b", credit: "90" }]), "déséquilibrée");
  await expectThrow("ligne avec débit ET crédit REJETÉE",
    () => validateLines([{ accountId: "a", debit: "50", credit: "50" }, { accountId: "b", credit: "50" }]));
  await expectThrow("écriture à une seule ligne REJETÉE",
    () => validateLines([{ accountId: "a", debit: "100" }]), "2 lignes");
  await expectThrow("montant négatif REJETÉ",
    () => validateLines([{ accountId: "a", debit: "-100" }, { accountId: "b", credit: "-100" }]));
  await expectThrow("ligne à montant nul REJETÉE",
    () => validateLines([{ accountId: "a", debit: "0" }, { accountId: "b", credit: "0" }]));

  // ── 2) Tests du moteur en base (transaction annulée → rien n'est persisté) ─
  console.log("\n[2] Comptabilisation, idempotence, contrepassation (base, rollback)");
  const enc = await prisma.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "1000" } } });
  const rev = await prisma.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "4000" } } });
  const tps = await prisma.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "2200" } } });
  const tvq = await prisma.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "2210" } } });
  const src = "TEST-" + Date.now();

  try {
    await prisma.$transaction(async (tx) => {
      // Facture client : Dr Encaisse 114,98 / Cr Produits 100 / Cr TPS 5 / Cr TVQ 9,98 (exemple équilibré)
      const e = await postEntryTx(tx, {
        date: new Date(),
        description: "Test facture client",
        sourceType: "FACTURE_CLIENT",
        sourceId: src,
        lignes: [
          { accountId: enc.id, debit: "114.98" },
          { accountId: rev.id, credit: "100.00" },
          { accountId: tps.id, credit: "5.00" },
          { accountId: tvq.id, credit: "9.98" },
        ],
      });
      const sumDr = e.lignes.reduce((s, l) => s.plus(l.debit), D(0));
      const sumCr = e.lignes.reduce((s, l) => s.plus(l.credit), D(0));
      ok("écriture comptabilisée : Σdr=Σcr", sumDr.equals(sumCr) && sumDr.equals(D("114.98")));
      ok("numéro séquentiel attribué (EJ-…)", /^EJ-\d{6}$/.test(e.numero));
      ok("statut COMPTABILISE", e.statut === "COMPTABILISE");

      // Idempotence : rejouer la même pièce ne crée pas de doublon
      const e2 = await postEntryTx(tx, {
        date: new Date(), description: "Test facture client (rejoué)",
        sourceType: "FACTURE_CLIENT", sourceId: src,
        lignes: [
          { accountId: enc.id, debit: "114.98" }, { accountId: rev.id, credit: "100.00" },
          { accountId: tps.id, credit: "5.00" }, { accountId: tvq.id, credit: "9.98" },
        ],
      });
      ok("idempotence : même pièce → même écriture", e2.id === e.id);

      // Contrepassation
      const r = await reverseEntryTx(tx, e.id, { description: "Annulation test" });
      ok("contrepassation : pointe vers l'originale", r.reversalOfId === e.id);
      ok("contrepassation : débits/crédits inversés", r.lignes.reduce((s, l) => s.plus(l.debit), D(0)).equals(D("114.98")));
      // net par compte (original + contrepassation) = 0
      const all = [...e.lignes, ...r.lignes];
      const net = new Map<string, Prisma.Decimal>();
      for (const l of all) {
        const cur = net.get(l.accountId) ?? D(0);
        net.set(l.accountId, cur.plus(l.debit).minus(l.credit));
      }
      ok("original + contrepassation = solde nul par compte", [...net.values()].every((v) => v.equals(D(0))));

      // Contrepassation idempotente
      const r2 = await reverseEntryTx(tx, e.id, {});
      ok("contrepassation idempotente : même écriture miroir", r2.id === r.id);

      // On ne contrepasse pas une contrepassation
      await expectThrow("contrepasser une contrepassation REJETÉ", () => reverseEntryTx(tx, r.id, {}));

      // 2 écritures seulement pour cette pièce (originale + reversal)
      const count = await tx.journalEntry.count({ where: { sourceId: src } });
      ok("exactement 2 écritures pour la pièce (originale + contrepassation)", count === 2);

      throw sentinel; // annule toute la transaction de test
    });
  } catch (e) {
    if (e !== sentinel) throw e;
  }

  // ── 3) Rejet d'une écriture déséquilibrée au niveau du moteur (rien écrit) ─
  console.log("\n[3] Rejet base : écriture déséquilibrée non persistée");
  const srcBad = "TESTBAD-" + Date.now();
  await expectThrow("postEntry déséquilibré → exception", () =>
    postEntry(prisma, {
      date: new Date(), description: "Déséquilibré", sourceType: "MANUEL",
      lignes: [{ accountId: enc.id, debit: "100" }, { accountId: rev.id, credit: "90" }],
    }), "déséquilibrée");
  const persisted = await prisma.journalEntry.count({ where: { description: "Déséquilibré" } });
  ok("aucune écriture déséquilibrée persistée", persisted === 0);

  console.log(`\n────────────\nRésultat : ${pass} réussis, ${fail} échoués.`);
  if (fail > 0) process.exit(1);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
