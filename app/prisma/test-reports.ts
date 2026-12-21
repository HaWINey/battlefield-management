import { PrismaClient, Prisma } from "@prisma/client";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { postInvoiceTx, postPaymentRecuTx, postBillTx, postExpenseTx, postLaborTx, postAmortissementTx } from "../src/lib/accounting/documents";
import { balanceVerification, etatResultats, bilan, sommaireTaxes, rentabiliteProjets, ageClients } from "../src/lib/accounting/reports";

// Multi-entreprise (étape 7, lot 3) : la comptabilité est par organisation → celle de Exemple.
const organizationId = ORG_OPERATEUR_ID;
const prisma = prismaPourOrg(new PrismaClient(), organizationId);
const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const sentinel = new Error("__ROLLBACK__");
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.error(`  ✗ ÉCHEC : ${name} ${detail}`); }
};

async function main() {
  try {
    await prisma.$transaction(async (tx) => {
      const acc = async (n: string) => (await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: n } } }));
      const a4000 = await acc("4000"), a5000 = await acc("5000"), a6250 = await acc("6250");
      const a1000 = await acc("1000"), a1500 = await acc("1500"), a1505 = await acc("1505"), a6500 = await acc("6500");
      const tpsTvq = await tx.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId, code: "TPS_TVQ" } } });
      const client = await tx.client.create({ data: { organizationId: ORG_OPERATEUR_ID, name: "Client Rapport", type: "RESIDENTIEL" } });
      const projet = await tx.project.create({ data: { organizationId: ORG_OPERATEUR_ID, name: "Chantier Rapport", clientId: client.id, secteur: "PAYSAGEMENT" } });
      const vendor = await tx.vendor.create({ data: { organizationId: ORG_OPERATEUR_ID, nom: "Fourn. Rapport" } });
      const echeance = new Date(Date.now() - 45 * 86400000);

      // Facture client 1000 $ (paysagement, projet) — partiellement payée 1000 $
      const inv = await tx.invoice.create({
        data: {
          organizationId,
          numero: "FAC-R1", clientId: client.id, projectId: projet.id, statut: "ENVOYEE", dateEcheance: echeance,
          sousTotal: "1000.00", tps: "50.00", tvq: "99.75", total: "1149.75",
          lignes: { create: [{ organizationId, description: "Aménagement", quantite: "1", prixUnitaire: "1000", montant: "1000.00", compteProduitId: a4000.id, taxCodeId: tpsTvq.id, projectId: projet.id, ordre: 0 }] },
        },
      });
      await postInvoiceTx(tx, inv.id);
      const pay = await tx.payment.create({ data: { organizationId, numero: "PR-R1", sens: "RECU", montant: "1000.00", compteBanqueId: a1000.id, invoiceId: inv.id } });
      await postPaymentRecuTx(tx, pay.id);

      // Facture fournisseur matériaux 300 $ (projet)
      const bill = await tx.bill.create({
        data: { organizationId, numero: "FF-R1", vendorId: vendor.id, projectId: projet.id, statut: "A_PAYER", sousTotal: "300.00", tps: "15.00", tvq: "29.93", total: "344.93",
          lignes: { create: [{ organizationId, description: "Pierre", quantite: "1", prixUnitaire: "300", montant: "300.00", compteId: a5000.id, taxCodeId: tpsTvq.id, projectId: projet.id, ordre: 0 }] } },
      });
      await postBillTx(tx, bill.id);

      // Dépense assurance 100 $ (frais généraux, sans projet)
      const exp = await tx.expense.create({ data: { organizationId, numero: "DEP-R1", compteId: a6250.id, montant: "100.00", taxCodeId: tpsTvq.id, compteBanqueId: a1000.id } });
      await postExpenseTx(tx, exp.id);

      // Main-d'œuvre 10 h × 40 $ = 400 $ (projet)
      const emp = await tx.resource.create({ data: { organizationId: ORG_OPERATEUR_ID, nom: "Ouvrier", type: "EMPLOYE", coutHoraire: "40.00" } });
      const tce = await tx.timeClockEntry.create({ data: { organizationId: ORG_OPERATEUR_ID, resourceId: emp.id, clockIn: new Date(), clockOut: new Date(), projectId: projet.id, method: "MANUAL", heuresTravaillees: "10.00", approved: true } });
      await postLaborTx(tx, tce.id);

      // Amortissement camion 60 000 $ / 10 ans = 500 $
      const asset = await tx.fixedAsset.create({ data: { organizationId, nom: "Camion", coutAcquisition: "60000.00", dateAcquisition: new Date(), methodeAmortissement: "LINEAIRE", tauxOuDuree: "10", valeurResiduelle: "0", compteActifId: a1500.id, compteAmortCumuleId: a1505.id, compteDotationId: a6500.id } });
      await postAmortissementTx(tx, asset.id, new Date());

      // ── RAPPORTS ───────────────────────────────────────────────────────────
      console.log("\n[A] Balance de vérification");
      const bv = await balanceVerification(tx);
      ok("équilibrée (Σdébits = Σcrédits)", bv.equilibre, `(${bv.totalDebit} / ${bv.totalCredit})`);

      console.log("\n[B] État des résultats");
      const er = await etatResultats(tx);
      ok("produits = 1000,00", er.totalProduits.equals(D("1000.00")), `(${er.totalProduits})`);
      ok("charges = 1300,00 (300 mat. + 400 m.o. + 100 assur. + 500 amort.)", er.totalCharges.equals(D("1300.00")), `(${er.totalCharges})`);
      ok("résultat net = −300,00 (perte)", er.resultatNet.equals(D("-300.00")), `(${er.resultatNet})`);

      console.log("\n[C] Bilan");
      const bl = await bilan(tx);
      ok("Actif = Passif + Capitaux + Résultat (BILAN ÉQUILIBRÉ)", bl.equilibre, `(actif ${bl.totalActif} vs ${bl.totalPassifEtCapitaux}, écart ${bl.ecart})`);
      ok("total actif = 594,68", bl.totalActif.equals(D("594.68")), `(${bl.totalActif})`);
      ok("résultat reporté aux capitaux = −300,00", bl.resultatNet.equals(D("-300.00")));

      console.log("\n[D] Sommaire TPS / TVQ");
      const tax = await sommaireTaxes(tx);
      ok("TPS perçue 50,00 ; CTI 20,00 ; nette 30,00", tax.tpsPercue.equals(D("50.00")) && tax.cti.equals(D("20.00")) && tax.tpsNette.equals(D("30.00")));
      ok("TVQ perçue 99,75 ; RTI 39,91 ; nette 59,84", tax.tvqPercue.equals(D("99.75")) && tax.rti.equals(D("39.91")) && tax.tvqNette.equals(D("59.84")), `(rti ${tax.rti})`);
      ok("à remettre = 89,84", tax.aRemettre.equals(D("89.84")), `(${tax.aRemettre})`);

      console.log("\n[E] Rentabilité par projet");
      const rent = await rentabiliteProjets(tx, { projectId: projet.id });
      const r0 = rent[0];
      ok("produits 1000 / charges 700 / marge 300", !!r0 && r0.produits.equals(D("1000.00")) && r0.charges.equals(D("700.00")) && r0.marge.equals(D("300.00")), `(${r0 ? `${r0.produits}/${r0.charges}/${r0.marge}` : "—"})`);

      console.log("\n[F] Âge des comptes clients");
      const age = await ageClients(tx);
      ok("total dû 149,75 (1149,75 − 1000 payé)", age.totalDu.equals(D("149.75")), `(${age.totalDu})`);
      ok("classé en 31-60 jours", age.totaux.j31_60.equals(D("149.75")));

      throw sentinel;
    });
  } catch (e) {
    if (e !== sentinel) throw e;
  }
  console.log(`\n────────────\nRésultat : ${pass} réussis, ${fail} échoués.`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
