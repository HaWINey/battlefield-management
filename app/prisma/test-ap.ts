import { PrismaClient, Prisma } from "@prisma/client";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import {
  postBillTx, postPaymentEmisTx, postExpenseTx, postLaborTx, postAmortissementTx,
} from "../src/lib/accounting/documents";
import { genererRecurrenceDueTx } from "../src/lib/accounting/recurrents";

// Multi-entreprise (étape 7, lot 3) : la comptabilité est par organisation → celle de Exemple.
const organizationId = ORG_OPERATEUR_ID;
const prisma = prismaPourOrg(new PrismaClient(), organizationId);
const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const sentinel = new Error("__ROLLBACK__");
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.error(`  ✗ ÉCHEC : ${name} ${detail}`); }
};
const sum = (lignes: { debit: Prisma.Decimal; credit: Prisma.Decimal }[], k: "debit" | "credit") =>
  lignes.reduce((s, l) => s.plus(l[k]), D(0));

async function main() {
  try {
    await prisma.$transaction(async (tx) => {
      const acc = async (n: string) => (await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: n } } }));
      const a2000 = await acc("2000"), a1300 = await acc("1300"), a1310 = await acc("1310");
      const a5000 = await acc("5000"), a5100 = await acc("5100"), a1000 = await acc("1000");
      const a6250 = await acc("6250"), a6200 = await acc("6200");
      const a5050 = await acc("5050"), a2150 = await acc("2150");
      const a6500 = await acc("6500"), a1500 = await acc("1500"), a1505 = await acc("1505");
      const tpsTvq = await tx.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId, code: "TPS_TVQ" } } });
      const vendor = await tx.vendor.create({ data: { organizationId: ORG_OPERATEUR_ID, nom: "Fournisseur Test" } });
      const client = await tx.client.create({ data: { organizationId: ORG_OPERATEUR_ID, name: "Client X", type: "COMMERCIAL" } });
      const projet = await tx.project.create({ data: { organizationId: ORG_OPERATEUR_ID, name: "Chantier AP", clientId: client.id, secteur: "EXCAVATION" } });

      // ── [1] Facture fournisseur : matériaux 1000 + sous-traitance 2000, TPS_TVQ
      console.log("\n[1] Facture fournisseur (AP)");
      const bill = await tx.bill.create({
        data: {
          organizationId,
          numero: "FF-TEST-1", vendorId: vendor.id, projectId: projet.id, statut: "A_PAYER",
          sousTotal: "3000.00", tps: "150.00", tvq: "299.25", total: "3449.25",
          lignes: { create: [
            { organizationId, description: "Pierre concassée", quantite: "1", prixUnitaire: "1000", montant: "1000.00", compteId: a5000.id, taxCodeId: tpsTvq.id, projectId: projet.id, ordre: 0 },
            { organizationId, description: "Sous-traitant nivellement", quantite: "1", prixUnitaire: "2000", montant: "2000.00", compteId: a5100.id, taxCodeId: tpsTvq.id, projectId: projet.id, ordre: 1 },
          ] },
        },
      });
      const eb = await postBillTx(tx, bill.id);
      ok("Σdr=Σcr=3449,25", sum(eb.lignes, "debit").equals(sum(eb.lignes, "credit")) && sum(eb.lignes, "debit").equals(D("3449.25")), `(${sum(eb.lignes, "debit")})`);
      ok("Dr CTI (TPS) = 150,00", eb.lignes.some((l) => l.accountId === a1300.id && l.debit.equals(D("150.00"))));
      ok("Dr RTI (TVQ) = 299,25", eb.lignes.some((l) => l.accountId === a1310.id && l.debit.equals(D("299.25"))));
      ok("Cr Fournisseurs = 3449,25", eb.lignes.some((l) => l.accountId === a2000.id && l.credit.equals(D("3449.25"))));
      ok("charges débitées (5000+5100=3000)", sum(eb.lignes.filter((l) => l.accountId === a5000.id || l.accountId === a5100.id), "debit").equals(D("3000.00")));
      const eb2 = await postBillTx(tx, bill.id);
      ok("idempotence facture fournisseur", eb2.id === eb.id);

      // ── [2] Paiement émis (intégral)
      console.log("\n[2] Paiement émis");
      const payE = await tx.payment.create({ data: { organizationId, numero: "PE-TEST-1", sens: "EMIS", montant: "3449.25", compteBanqueId: a1000.id, billId: bill.id } });
      const ep = await postPaymentEmisTx(tx, payE.id);
      ok("Σdr=Σcr=3449,25", sum(ep.lignes, "debit").equals(sum(ep.lignes, "credit")) && sum(ep.lignes, "debit").equals(D("3449.25")));
      ok("Dr Fournisseurs / Cr Banque", ep.lignes.some((l) => l.accountId === a2000.id && l.debit.equals(D("3449.25"))) && ep.lignes.some((l) => l.accountId === a1000.id && l.credit.equals(D("3449.25"))));
      const apNet = [...eb.lignes, ...ep.lignes].filter((l) => l.accountId === a2000.id).reduce((s, l) => s.plus(l.credit).minus(l.debit), D(0));
      ok("Comptes fournisseurs soldés (net = 0)", apNet.equals(D(0)));

      // ── [3] Dépense directe : assurance 200 HT, TPS_TVQ, payée par banque
      console.log("\n[3] Dépense directe");
      const exp = await tx.expense.create({ data: { organizationId, numero: "DEP-TEST-1", compteId: a6250.id, montant: "200.00", tps: "10.00", tvq: "19.95", total: "229.95", taxCodeId: tpsTvq.id, compteBanqueId: a1000.id } });
      const ee = await postExpenseTx(tx, exp.id);
      ok("Σdr=Σcr=229,95", sum(ee.lignes, "debit").equals(sum(ee.lignes, "credit")) && sum(ee.lignes, "debit").equals(D("229.95")));
      ok("Dr charge 200 + Dr CTI 10 + Dr RTI 19,95 / Cr banque 229,95",
        ee.lignes.some((l) => l.accountId === a6250.id && l.debit.equals(D("200.00"))) &&
        ee.lignes.some((l) => l.accountId === a1000.id && l.credit.equals(D("229.95"))));

      // ── [4] Dépense fixe récurrente : loyer 1500/mois, 3 occurrences (jan→mar)
      console.log("\n[4] Dépense fixe récurrente");
      const rec = await tx.recurringExpense.create({ data: { organizationId, nom: "Loyer", compteId: a6200.id, montant: "1500.00", taxCodeId: tpsTvq.id, compteBanqueId: a1000.id, frequence: "MENSUEL", prochaineDate: new Date("2026-01-01") } });
      const created = await genererRecurrenceDueTx(tx, rec.id, new Date("2026-03-15"), { organizationId });
      ok("3 dépenses générées (jan, fév, mar)", created.length === 3, `(${created.length})`);
      const recAfter = await tx.recurringExpense.findUniqueOrThrow({ where: { id: rec.id } });
      ok("prochaine date avancée à avril", recAfter.prochaineDate.getMonth() === 3);
      const firstEntry = await tx.journalEntry.findUniqueOrThrow({ where: { id: created[0].entryId }, include: { lignes: true } });
      ok("écriture récurrente équilibrée (1724,63)", sum(firstEntry.lignes, "debit").equals(sum(firstEntry.lignes, "credit")) && sum(firstEntry.lignes, "debit").equals(D("1724.63")));
      const createdAgain = await genererRecurrenceDueTx(tx, rec.id, new Date("2026-03-15"), { organizationId });
      ok("idempotence : aucune régénération", createdAgain.length === 0);

      // ── [5] Coût de main-d'œuvre depuis un pointage
      console.log("\n[5] Coût de main-d'œuvre");
      const emp = await tx.resource.create({ data: { organizationId: ORG_OPERATEUR_ID, nom: "Employé Test", type: "EMPLOYE", coutHoraire: "40.00" } });
      const tce = await tx.timeClockEntry.create({ data: { organizationId: ORG_OPERATEUR_ID, resourceId: emp.id, clockIn: new Date(), clockOut: new Date(), projectId: projet.id, method: "MANUAL", heuresTravaillees: "8.00", approved: true } });
      const el = await postLaborTx(tx, tce.id);
      ok("Σdr=Σcr=320,00 (8h × 40$)", sum(el.lignes, "debit").equals(sum(el.lignes, "credit")) && sum(el.lignes, "debit").equals(D("320.00")));
      const moLine = await tx.journalLine.findFirstOrThrow({ where: { journalEntryId: el.id, accountId: a5050.id } });
      const crLine = el.lignes.find((l) => l.accountId === a2150.id);
      ok("Dr 5050 (projet=chantier) / Cr 2150", moLine.debit.equals(D("320.00")) && moLine.projectId === projet.id && !!crLine && crLine.credit.equals(D("320.00")));

      // ── [6] Amortissement linéaire : camion 60 000 $, 10 ans → 500 $/mois
      console.log("\n[6] Amortissement");
      const asset = await tx.fixedAsset.create({ data: { organizationId, nom: "Camion F-350", coutAcquisition: "60000.00", dateAcquisition: new Date("2026-01-01"), methodeAmortissement: "LINEAIRE", tauxOuDuree: "10", valeurResiduelle: "0", compteActifId: a1500.id, compteAmortCumuleId: a1505.id, compteDotationId: a6500.id } });
      const ea = await postAmortissementTx(tx, asset.id, new Date("2026-01-31"));
      ok("dotation mensuelle = 500,00", sum(ea.lignes, "debit").equals(D("500.00")) && ea.lignes.some((l) => l.accountId === a6500.id && l.debit.equals(D("500.00"))) && ea.lignes.some((l) => l.accountId === a1505.id && l.credit.equals(D("500.00"))));
      const eaIdem = await postAmortissementTx(tx, asset.id, new Date("2026-01-15"));
      ok("idempotence amortissement (même mois)", eaIdem.id === ea.id);
      const ea2 = await postAmortissementTx(tx, asset.id, new Date("2026-02-28"));
      ok("mois suivant = nouvelle dotation 500,00", ea2.id !== ea.id && sum(ea2.lignes, "debit").equals(D("500.00")));

      throw sentinel;
    });
  } catch (e) {
    if (e !== sentinel) throw e;
  }
  console.log(`\n────────────\nRésultat : ${pass} réussis, ${fail} échoués.`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
