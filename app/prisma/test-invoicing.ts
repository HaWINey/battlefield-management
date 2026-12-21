import { PrismaClient, Prisma } from "@prisma/client";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { postInvoiceTx, postPaymentRecuTx, convertQuoteToInvoiceTx } from "../src/lib/accounting/documents";

// Multi-entreprise (étape 7, lot 3) : la comptabilité est par organisation → celle de Exemple.
const organizationId = ORG_OPERATEUR_ID;
const prisma = prismaPourOrg(new PrismaClient(), organizationId);
const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const sentinel = new Error("__ROLLBACK__");

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ÉCHEC : ${name} ${detail}`); }
}

async function main() {
  try {
    await prisma.$transaction(async (tx) => {
      const a4000 = await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "4000" } } });
      const a4010 = await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "4010" } } });
      const ar = await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "1100" } } });
      const banque = await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "1000" } } });
      const c2200 = await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "2200" } } });
      const c2210 = await tx.account.findUniqueOrThrow({ where: { organizationId_numero: { organizationId, numero: "2210" } } });
      const tpsTvq = await tx.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId, code: "TPS_TVQ" } } });

      const client = await tx.client.create({ data: { organizationId: ORG_OPERATEUR_ID, name: "Client Test Compta", type: "RESIDENTIEL" } });
      const projet = await tx.project.create({ data: { organizationId: ORG_OPERATEUR_ID, name: "Chantier Test", clientId: client.id, secteur: "PAYSAGEMENT" } });

      // ── Facture : 1000 $ paysagement + 500 $ excavation, TPS_TVQ
      const inv = await tx.invoice.create({
        data: {
          organizationId,
          numero: "FAC-TEST-1", clientId: client.id, projectId: projet.id, statut: "ENVOYEE",
          sousTotal: "1500.00", tps: "75.00", tvq: "149.63", total: "1724.63",
          lignes: {
            create: [
              { organizationId, description: "Aménagement paysager", quantite: "1", prixUnitaire: "1000", montant: "1000.00", compteProduitId: a4000.id, taxCodeId: tpsTvq.id, projectId: projet.id, ordre: 0 },
              { organizationId, description: "Excavation", quantite: "1", prixUnitaire: "500", montant: "500.00", compteProduitId: a4010.id, taxCodeId: tpsTvq.id, projectId: projet.id, ordre: 1 },
            ],
          },
        },
      });

      console.log("\n[1] Comptabilisation de la facture client");
      const e = await postInvoiceTx(tx, inv.id);
      const sumDr = e.lignes.reduce((s, l) => s.plus(l.debit), D(0));
      const sumCr = e.lignes.reduce((s, l) => s.plus(l.credit), D(0));
      ok("Σ débits = Σ crédits = 1724,63", sumDr.equals(sumCr) && sumDr.equals(D("1724.63")), `(${sumDr} / ${sumCr})`);
      const arLine = e.lignes.find((l) => l.accountId === ar.id);
      ok("Dr Comptes clients = total (1724,63)", !!arLine && arLine.debit.equals(D("1724.63")));
      const revCr = e.lignes.filter((l) => l.accountId === a4000.id || l.accountId === a4010.id).reduce((s, l) => s.plus(l.credit), D(0));
      ok("Cr Produits = sous-total (1500,00)", revCr.equals(D("1500.00")));
      const tpsLine = e.lignes.find((l) => l.accountId === c2200.id);
      ok("Cr TPS à percevoir = 75,00", !!tpsLine && tpsLine.credit.equals(D("75.00")));
      const tvqLine = e.lignes.find((l) => l.accountId === c2210.id);
      ok("Cr TVQ à percevoir = 149,63", !!tvqLine && tvqLine.credit.equals(D("149.63")));
      ok("source = FACTURE_CLIENT", e.sourceType === "FACTURE_CLIENT" && e.sourceId === inv.id);

      // Idempotence
      const e2 = await postInvoiceTx(tx, inv.id);
      ok("idempotence : re-comptabiliser → même écriture", e2.id === e.id);

      // ── Paiement reçu (intégral)
      console.log("\n[2] Paiement reçu");
      const pay = await tx.payment.create({
        data: { organizationId, numero: "PAY-TEST-1", sens: "RECU", montant: "1724.63", compteBanqueId: banque.id, invoiceId: inv.id },
      });
      const ep = await postPaymentRecuTx(tx, pay.id);
      const pdr = ep.lignes.reduce((s, l) => s.plus(l.debit), D(0));
      const pcr = ep.lignes.reduce((s, l) => s.plus(l.credit), D(0));
      ok("paiement : Σdr=Σcr=1724,63", pdr.equals(pcr) && pdr.equals(D("1724.63")));
      ok("Dr Banque", ep.lignes.some((l) => l.accountId === banque.id && l.debit.equals(D("1724.63"))));
      ok("Cr Comptes clients", ep.lignes.some((l) => l.accountId === ar.id && l.credit.equals(D("1724.63"))));

      // Solde net des Comptes clients = 0 (facturé puis encaissé)
      const arAll = [...e.lignes, ...ep.lignes].filter((l) => l.accountId === ar.id);
      const arNet = arAll.reduce((s, l) => s.plus(l.debit).minus(l.credit), D(0));
      ok("Comptes clients soldés après encaissement (net = 0)", arNet.equals(D(0)));

      // ── Conversion d'un devis en facture
      console.log("\n[3] Conversion devis → facture (FAC-000001)");
      const quote = await tx.quote.create({
        data: {
          organizationId: ORG_OPERATEUR_ID, numero: "DEVIS-TEST-1", clientId: client.id, projectId: projet.id, status: "ACCEPTE",
          sousTotal: "2000.00", tps: "100.00", tvq: "199.50", total: "2299.50",
          lignes: { create: [{ organizationId: ORG_OPERATEUR_ID, description: "Pavage entrée", quantite: "1", prixUnitaire: "2000", montant: "2000.00", ordre: 0 }] },
        },
      });
      const facture = await convertQuoteToInvoiceTx(tx, quote.id, { compteProduitNumero: "4020", taxCodeCode: "TPS_TVQ" });
      ok("numéro FAC-000001", /^FAC-\d{6}$/.test(facture.numero), `(${facture.numero})`);
      ok("totaux repris : sous-total 2000,00", new Prisma.Decimal(facture.sousTotal).equals(D("2000.00")));
      ok("totaux repris : TVQ 199,50", new Prisma.Decimal(facture.tvq).equals(D("199.50")));
      ok("total 2299,50", new Prisma.Decimal(facture.total).equals(D("2299.50")));
      ok("ligne de devis copiée", facture.lignes.length === 1);

      throw sentinel;
    });
  } catch (e) {
    if (e !== sentinel) throw e;
  }

  console.log(`\n────────────\nRésultat : ${pass} réussis, ${fail} échoués.`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
