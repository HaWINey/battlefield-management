import { Prisma, type PrismaClient } from "@prisma/client";
import { postEntryTx, PostingError, nextSequence, clientComptable, type LineInput } from "./posting";
import { computeTotaux, montantLigne, type LigneTaxable } from "./tax";
import { COMPTES } from "./chart";
import { jourComptable } from "@/lib/fuseau-quebec";
import { refusPaiement } from "./garde-paiement";

const D = Prisma.Decimal;
const ZERO = new D(0);

/**
 * Étape 7 (lot 3) : chaque fonction *Tx travaille dans UNE organisation — `opts.organizationId`, sinon
 * celle du tx enveloppé (prismaPourOrg), sinon l'organisation active. Pièce, comptes, taxes, séquences
 * et écriture sont tous de cette organisation (une pièce d'une autre organisation = introuvable).
 */
type OptsDoc = { createdById?: string | null; organizationId?: string };

async function accountByNumero(tx: Prisma.TransactionClient, numero: string, organizationId: string) {
  const a = await tx.account.findUnique({ where: { organizationId_numero: { organizationId, numero } } });
  if (!a) throw new PostingError(`Compte ${numero} introuvable dans le plan comptable.`);
  return a;
}

/**
 * Ligne d'écriture à montant signé : un montant négatif inverse le sens
 * débit/crédit (facture de remboursement / note de crédit). Montant nul → null
 * (à filtrer), car le validateur refuse les lignes à zéro.
 */
function signedLine(
  accountId: string,
  montant: Prisma.Decimal,
  sens: "debit" | "credit",
  extra: { description?: string; projectId?: string | null } = {},
): LineInput | null {
  const m = montant.toDecimalPlaces(2);
  if (m.isZero()) return null;
  const side: "debit" | "credit" = m.isNegative()
    ? (sens === "debit" ? "credit" : "debit")
    : sens;
  return side === "debit"
    ? { accountId, debit: m.abs(), ...extra }
    : { accountId, credit: m.abs(), ...extra };
}

/**
 * Comptabilise une facture client (comptabilité d'exercice : taxes exigibles à la facturation).
 *   Dr Comptes clients (total)
 *   Cr Produits (par compte de produit + projet, pour le job costing)
 *   Cr TPS à percevoir / Cr TVQ à percevoir
 * Idempotent par (FACTURE_CLIENT, invoice.id).
 */
export async function postInvoiceTx(
  txRecu: Prisma.TransactionClient,
  invoiceId: string,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { lignes: { include: { taxCode: true } }, client: true },
  });
  if (inv.statut === "BROUILLON") throw new PostingError("Une facture en brouillon ne se comptabilise pas (passez-la à ENVOYEE).");
  if (inv.statut === "ANNULEE") throw new PostingError("Une facture annulée ne se comptabilise pas.");
  if (inv.lignes.length === 0) throw new PostingError("Facture sans ligne.");

  const ar = await accountByNumero(tx, COMPTES.CLIENTS, organizationId);

  // Produits regroupés par (compte, projet) ; taxes regroupées par compte de taxe.
  const revenus = new Map<string, { accountId: string; projectId: string | null; montant: Prisma.Decimal }>();
  const tpsParCompte = new Map<string, Prisma.Decimal>();
  const tvqParCompte = new Map<string, Prisma.Decimal>();
  let totalTaxes = ZERO;
  let sousTotal = ZERO;

  for (const l of inv.lignes) {
    const m = new D(l.montant).toDecimalPlaces(2);
    sousTotal = sousTotal.plus(m);
    const key = `${l.compteProduitId}|${l.projectId ?? ""}`;
    const cur = revenus.get(key) ?? { accountId: l.compteProduitId, projectId: l.projectId, montant: ZERO };
    cur.montant = cur.montant.plus(m);
    revenus.set(key, cur);

    if (l.taxCode) {
      const tps = m.times(l.taxCode.tauxTps).toDecimalPlaces(2);
      const tvq = m.times(l.taxCode.tauxTvq).toDecimalPlaces(2);
      // !isZero() (et non > 0) : les taxes négatives des notes de crédit comptent aussi.
      if (l.taxCode.compteTpsAPercevoirId && !tps.isZero()) {
        tpsParCompte.set(l.taxCode.compteTpsAPercevoirId, (tpsParCompte.get(l.taxCode.compteTpsAPercevoirId) ?? ZERO).plus(tps));
        totalTaxes = totalTaxes.plus(tps);
      }
      if (l.taxCode.compteTvqAPercevoirId && !tvq.isZero()) {
        tvqParCompte.set(l.taxCode.compteTvqAPercevoirId, (tvqParCompte.get(l.taxCode.compteTvqAPercevoirId) ?? ZERO).plus(tvq));
        totalTaxes = totalTaxes.plus(tvq);
      }
    }
  }

  const total = sousTotal.plus(totalTaxes);
  const lignes: LineInput[] = [];
  const push = (l: LineInput | null) => { if (l) lignes.push(l); };
  push(signedLine(ar.id, total, "debit", { description: `Facture ${inv.numero} — ${inv.client.name}` }));
  for (const r of revenus.values()) {
    push(signedLine(r.accountId, r.montant, "credit", { projectId: r.projectId, description: "Produits" }));
  }
  for (const [accountId, montant] of tpsParCompte) push(signedLine(accountId, montant, "credit", { description: "TPS à percevoir" }));
  for (const [accountId, montant] of tvqParCompte) push(signedLine(accountId, montant, "credit", { description: "TVQ à percevoir" }));

  return postEntryTx(tx, {
    organizationId,
    date: inv.date,
    description: `Facture ${inv.numero}`,
    sourceType: "FACTURE_CLIENT",
    sourceId: inv.id,
    createdById: opts.createdById,
    lignes,
  });
}

/**
 * Comptabilise un paiement reçu : Dr Banque / Cr Comptes clients.
 * Idempotent par (PAIEMENT_RECU, payment.id).
 */
export async function postPaymentRecuTx(
  txRecu: Prisma.TransactionClient,
  paymentId: string,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.sens !== "RECU") throw new PostingError("postPaymentRecu attend un paiement RECU.");
  const ar = await accountByNumero(tx, COMPTES.CLIENTS, organizationId);
  // Montant négatif = remboursement au client (sens inversé automatiquement).
  const m = new D(p.montant);
  const lignes = [
    signedLine(p.compteBanqueId, m, "debit", { description: m.isNegative() ? "Remboursement émis" : "Encaissement" }),
    signedLine(ar.id, m, "credit", { description: "Règlement client" }),
  ].filter((l): l is LineInput => l !== null);
  return postEntryTx(tx, {
    organizationId,
    date: p.date,
    description: `Paiement reçu ${p.numero}`,
    sourceType: "PAIEMENT_RECU",
    sourceId: p.id,
    createdById: opts.createdById,
    lignes,
  });
}

/**
 * Encaissement d'une facture client DANS une transaction existante (L1-09 + L2B-23) : verrou de la ligne de la facture,
 * garde des paiements, pièce PAY- (séquence), écriture Dr Banque / Cr Clients, statut PAYEE si soldée. Lève en cas de
 * refus : l'appelant qui encaisse plusieurs factures d'un même virement voit TOUT annulé (rien d'enregistré à moitié).
 * Renvoie l'identifiant du paiement créé.
 */
export async function encaisserFactureTx(
  txRecu: Prisma.TransactionClient,
  p: { invoiceId: string; montant: number; compteBanqueId: string; date?: string | Date | null; createdById?: string | null; organizationId?: string },
): Promise<string> {
  const { db: tx, organizationId } = await clientComptable(txRecu, p.organizationId);
  // Verrou de ligne EN PREMIER (le 2e appel simultané attend la fin du 1er, puis voit son paiement).
  await tx.invoice.update({ where: { id: p.invoiceId }, data: { updatedAt: new Date() } });
  const avant = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId }, include: { payments: true } });
  const refus = refusPaiement({
    statut: avant.statut,
    total: Number(avant.total),
    dejaPaye: Number(avant.payments.reduce((s, x) => s.plus(new D(x.montant)), ZERO)),
    montant: Number(p.montant),
  });
  if (refus) throw new PostingError(`${avant.numero} : ${refus}`);
  const seq = await nextSequence(tx, "payment", organizationId);
  const pay = await tx.payment.create({
    data: {
      organizationId, numero: `PAY-${String(seq).padStart(6, "0")}`, sens: "RECU", montant: new D(p.montant), compteBanqueId: p.compteBanqueId,
      invoiceId: p.invoiceId, date: jourComptable(p.date ?? undefined), createdById: p.createdById ?? null,
    },
  });
  await postPaymentRecuTx(tx, pay.id, { createdById: p.createdById, organizationId });
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId }, include: { payments: true } });
  const paye = inv.payments.reduce((s, x) => s.plus(new D(x.montant)), ZERO);
  // Valeurs absolues : une note de crédit (total négatif) est réglée par des remboursements négatifs.
  if (paye.abs().greaterThanOrEqualTo(new D(inv.total).abs())) await tx.invoice.update({ where: { id: p.invoiceId }, data: { statut: "PAYEE" } });
  return pay.id;
}

/**
 * Convertit un devis accepté en facture client (brouillon). Reprend les lignes du devis ;
 * un compte de produit par défaut est requis (ventilation par secteur possible ensuite).
 * Numéro FAC-000001 (séquence dédiée).
 */
export async function convertQuoteToInvoiceTx(
  txRecu: Prisma.TransactionClient,
  quoteId: string,
  opts: { compteProduitNumero: string; taxCodeCode?: string; createdById?: string | null; dateEcheanceJours?: number; organizationId?: string },
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const quote = await tx.quote.findUniqueOrThrow({
    where: { id: quoteId },
    include: { lignes: { orderBy: { ordre: "asc" } }, invoice: true },
  });
  if (quote.invoice) throw new PostingError(`Le devis ${quote.numero} a déjà une facture (${quote.invoice.numero}).`);
  if (!quote.clientId) throw new PostingError("Le devis n'a pas de client (destinataire = lead). Convertissez le lead d'abord.");

  const compte = await accountByNumero(tx, opts.compteProduitNumero, organizationId);
  const taxCode = opts.taxCodeCode
    ? await tx.taxCode.findUnique({ where: { organizationId_code: { organizationId, code: opts.taxCodeCode } } })
    : await tx.taxCode.findUnique({ where: { organizationId_code: { organizationId, code: "TPS_TVQ" } } });
  if (!taxCode) throw new PostingError("Code de taxe introuvable.");

  const lignesData = quote.lignes.map((l, i) => ({
    organizationId,
    description: l.description,
    quantite: l.quantite,
    prixUnitaire: l.prixUnitaire,
    montant: montantLigne(l.quantite, l.prixUnitaire),
    compteProduitId: compte.id,
    taxCodeId: taxCode.id,
    projectId: quote.projectId,
    ordre: i,
  }));

  const totaux = computeTotaux(
    lignesData.map<LigneTaxable>((l) => ({ montant: l.montant, tauxTps: taxCode.tauxTps, tauxTvq: taxCode.tauxTvq })),
    // Taxes sur le total, comme la soumission (L2A-27) : la facture égale le montant signé au cent près.
    { mode: "total" },
  );

  const seq = await nextSequence(tx, "invoice", organizationId);
  const numero = `FAC-${String(seq).padStart(6, "0")}`;
  const dateEcheance = opts.dateEcheanceJours
    ? new Date(Date.now() + opts.dateEcheanceJours * 86400000)
    : null;

  return tx.invoice.create({
    data: {
      organizationId,
      numero,
      clientId: quote.clientId,
      projectId: quote.projectId,
      quoteId: quote.id,
      statut: "BROUILLON",
      sousTotal: totaux.sousTotal,
      tps: totaux.tps,
      tvq: totaux.tvq,
      total: totaux.total,
      createdById: opts.createdById ?? null,
      lignes: { create: lignesData },
    },
    include: { lignes: true },
  });
}

/**
 * Comptabilise une facture fournisseur (AP) :
 *   Dr Charges/Actif (par compte + projet) / Dr CTI 1300 / Dr RTI 1310 / Cr Fournisseurs 2000.
 * Idempotent par (FACTURE_FOURNISSEUR, bill.id).
 */
export async function postBillTx(
  txRecu: Prisma.TransactionClient,
  billId: string,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const bill = await tx.bill.findUniqueOrThrow({
    where: { id: billId },
    include: { lignes: { include: { taxCode: true } }, vendor: true },
  });
  if (bill.statut === "BROUILLON") throw new PostingError("Facture fournisseur en brouillon : passez-la à A_PAYER.");
  if (bill.statut === "ANNULEE") throw new PostingError("Facture fournisseur annulée.");
  if (bill.lignes.length === 0) throw new PostingError("Facture fournisseur sans ligne.");

  const ap = await accountByNumero(tx, COMPTES.FOURNISSEURS, organizationId);
  const charges = new Map<string, { accountId: string; projectId: string | null; montant: Prisma.Decimal }>();
  const ctiParCompte = new Map<string, Prisma.Decimal>();
  const rtiParCompte = new Map<string, Prisma.Decimal>();
  let sousTotal = ZERO;
  let totalTaxes = ZERO;

  for (const l of bill.lignes) {
    const m = new D(l.montant).toDecimalPlaces(2);
    sousTotal = sousTotal.plus(m);
    const key = `${l.compteId}|${l.projectId ?? ""}`;
    const cur = charges.get(key) ?? { accountId: l.compteId, projectId: l.projectId, montant: ZERO };
    cur.montant = cur.montant.plus(m);
    charges.set(key, cur);

    if (l.taxCode) {
      const tps = m.times(l.taxCode.tauxTps).toDecimalPlaces(2);
      const tvq = m.times(l.taxCode.tauxTvq).toDecimalPlaces(2);
      // !isZero() (et non > 0) : les taxes négatives des notes de crédit comptent aussi.
      if (l.taxCode.compteTpsCtiId && !tps.isZero()) {
        ctiParCompte.set(l.taxCode.compteTpsCtiId, (ctiParCompte.get(l.taxCode.compteTpsCtiId) ?? ZERO).plus(tps));
        totalTaxes = totalTaxes.plus(tps);
      }
      if (l.taxCode.compteTvqRtiId && !tvq.isZero()) {
        rtiParCompte.set(l.taxCode.compteTvqRtiId, (rtiParCompte.get(l.taxCode.compteTvqRtiId) ?? ZERO).plus(tvq));
        totalTaxes = totalTaxes.plus(tvq);
      }
    }
  }

  const total = sousTotal.plus(totalTaxes);
  const lignes: LineInput[] = [];
  const push = (l: LineInput | null) => { if (l) lignes.push(l); };
  for (const c of charges.values()) push(signedLine(c.accountId, c.montant, "debit", { projectId: c.projectId, description: "Charge/actif" }));
  for (const [accountId, montant] of ctiParCompte) push(signedLine(accountId, montant, "debit", { description: "CTI — TPS sur achats" }));
  for (const [accountId, montant] of rtiParCompte) push(signedLine(accountId, montant, "debit", { description: "RTI — TVQ sur achats" }));
  push(signedLine(ap.id, total, "credit", { description: `Facture fourn. ${bill.numero} — ${bill.vendor.nom}` }));

  return postEntryTx(tx, {
    organizationId,
    date: bill.date,
    description: `Facture fournisseur ${bill.numero}`,
    sourceType: "FACTURE_FOURNISSEUR",
    sourceId: bill.id,
    createdById: opts.createdById,
    lignes,
  });
}

/** Paiement émis : Dr Comptes fournisseurs / Cr Banque. Idempotent (PAIEMENT_EMIS, payment.id). */
export async function postPaymentEmisTx(
  txRecu: Prisma.TransactionClient,
  paymentId: string,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.sens !== "EMIS") throw new PostingError("postPaymentEmis attend un paiement EMIS.");
  const ap = await accountByNumero(tx, COMPTES.FOURNISSEURS, organizationId);
  // Montant négatif = remboursement reçu du fournisseur (sens inversé automatiquement).
  const m = new D(p.montant);
  const lignes = [
    signedLine(ap.id, m, "debit", { description: "Règlement fournisseur" }),
    signedLine(p.compteBanqueId, m, "credit", { description: m.isNegative() ? "Remboursement reçu" : "Décaissement" }),
  ].filter((l): l is LineInput => l !== null);
  return postEntryTx(tx, {
    organizationId,
    date: p.date,
    description: `Paiement émis ${p.numero}`,
    sourceType: "PAIEMENT_EMIS",
    sourceId: p.id,
    createdById: opts.createdById,
    lignes,
  });
}

/**
 * Dépense directe (reçu) payée immédiatement :
 *   Dr Charge (HT) / Dr CTI / Dr RTI / Cr Banque (total).
 * Idempotent par (DEPENSE, expense.id).
 */
export async function postExpenseTx(
  txRecu: Prisma.TransactionClient,
  expenseId: string,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const exp = await tx.expense.findUniqueOrThrow({ where: { id: expenseId }, include: { taxCode: true } });
  const m = new D(exp.montant).toDecimalPlaces(2);
  // Taxes : recalculées depuis le code de taxe s'il y en a un ; sinon on honore
  // les montants EXACTS stockés sur la dépense (reçus scannés — les taxes réelles
  // d'une facture ne suivent pas toujours les taux théoriques).
  const tps = exp.taxCode ? m.times(exp.taxCode.tauxTps).toDecimalPlaces(2) : new D(exp.tps).toDecimalPlaces(2);
  const tvq = exp.taxCode ? m.times(exp.taxCode.tauxTvq).toDecimalPlaces(2) : new D(exp.tvq).toDecimalPlaces(2);
  const total = m.plus(tps).plus(tvq);

  // Montants négatifs = remboursement (note de crédit) : sens inversé par signedLine.
  const lignes: LineInput[] = [];
  const push = (l: LineInput | null) => { if (l) lignes.push(l); };
  push(signedLine(exp.compteId, m, "debit", { projectId: exp.projectId, description: "Charge" }));
  if (!tps.isZero()) {
    const cptTps = exp.taxCode?.compteTpsCtiId ?? (await accountByNumero(tx, "1300", organizationId)).id;
    push(signedLine(cptTps, tps, "debit", { description: "CTI" }));
  }
  if (!tvq.isZero()) {
    const cptTvq = exp.taxCode?.compteTvqRtiId ?? (await accountByNumero(tx, "1310", organizationId)).id;
    push(signedLine(cptTvq, tvq, "debit", { description: "RTI" }));
  }
  push(signedLine(exp.compteBanqueId, total, "credit", { description: `Dépense ${exp.numero}` }));

  return postEntryTx(tx, {
    organizationId,
    date: exp.date,
    description: `Dépense ${exp.numero}`,
    sourceType: "DEPENSE",
    sourceId: exp.id,
    createdById: opts.createdById,
    lignes,
  });
}

/**
 * Échéance suivante d'une récurrence (L2B-25) : calcul sur le JOUR comptable, jamais `setMonth` (31 janv. + 1 mois donnait
 * le 3 mars). Le jour est borné au dernier jour du mois cible et revient au jour d'origine `jourAncre` quand le mois le
 * permet : 31 janv. → 28 févr. → 31 mars. Sans `jourAncre` : le jour de `d`. Rendu à midi UTC (jour comptable).
 */
export function avancerDate(d: Date, freq: "MENSUEL" | "TRIMESTRIEL" | "SEMESTRIEL" | "ANNUEL", jourAncre?: number): Date {
  const mois = { MENSUEL: 1, TRIMESTRIEL: 3, SEMESTRIEL: 6, ANNUEL: 12 }[freq];
  const [a, m, j] = jourComptable(d).toISOString().slice(0, 10).split("-").map(Number);
  const cible = m - 1 + mois; // mois 0-based, peut dépasser 11
  const annee = a + Math.floor(cible / 12);
  const moisCible = cible % 12;
  const dernierJour = new Date(Date.UTC(annee, moisCible + 1, 0)).getUTCDate();
  return new Date(Date.UTC(annee, moisCible, Math.min(jourAncre ?? j, dernierJour), 12));
}

/**
 * Coût de main-d'œuvre d'un pointage : Dr 5050 (projet) / Cr 2150 Salaires à payer.
 * Coût = heures travaillées × coût horaire. Idempotent (MAIN_OEUVRE, timeClockEntry.id).
 */
export async function postLaborTx(
  txRecu: Prisma.TransactionClient,
  timeClockEntryId: string,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const tce = await tx.timeClockEntry.findUniqueOrThrow({ where: { id: timeClockEntryId }, include: { resource: true } });
  if (!tce.heuresTravaillees) throw new PostingError("Pointage sans heures calculées (non terminé).");
  const taux = tce.resource.coutHoraire ?? new D(0);
  const cout = new D(tce.heuresTravaillees).times(taux).toDecimalPlaces(2);
  if (cout.lessThanOrEqualTo(ZERO)) throw new PostingError("Coût de main-d'œuvre nul (coût horaire manquant).");
  const mo = await accountByNumero(tx, "5050", organizationId);
  const salairesAPayer = await accountByNumero(tx, "2150", organizationId);
  return postEntryTx(tx, {
    organizationId,
    date: jourComptable(tce.clockIn), // jour de Québec du quart (un quart du soir reste de ce jour-là)
    description: `Main-d'œuvre — ${tce.resource.nom}`,
    sourceType: "MAIN_OEUVRE",
    sourceId: tce.id,
    createdById: opts.createdById,
    lignes: [
      { accountId: mo.id, debit: cout, projectId: tce.projectId, description: "Main-d'œuvre directe" },
      { accountId: salairesAPayer.id, credit: cout, description: "Salaires à payer" },
    ],
  });
}

/** Dotation mensuelle d'amortissement d'une immobilisation, pour un mois donné. */
export function montantAmortissementMensuel(
  asset: { coutAcquisition: Prisma.Decimal; valeurResiduelle: Prisma.Decimal; methodeAmortissement: "LINEAIRE" | "DEGRESSIF"; tauxOuDuree: Prisma.Decimal },
  cumulAmort: Prisma.Decimal,
): Prisma.Decimal {
  const cout = new D(asset.coutAcquisition);
  const residuelle = new D(asset.valeurResiduelle);
  const amortissable = cout.minus(residuelle);
  let mensuel: Prisma.Decimal;
  if (asset.methodeAmortissement === "LINEAIRE") {
    const moisTotal = new D(asset.tauxOuDuree).times(12);
    mensuel = moisTotal.greaterThan(ZERO) ? amortissable.dividedBy(moisTotal).toDecimalPlaces(2) : ZERO;
  } else {
    const vnc = cout.minus(cumulAmort); // valeur nette comptable
    mensuel = vnc.times(asset.tauxOuDuree).dividedBy(12).toDecimalPlaces(2);
  }
  // ne pas dépasser la valeur amortissable restante
  const restant = amortissable.minus(cumulAmort);
  if (mensuel.greaterThan(restant)) mensuel = restant.greaterThan(ZERO) ? restant : ZERO;
  return mensuel;
}

/**
 * Comptabilise l'amortissement d'un mois : Dr Dotation / Cr Amortissement cumulé.
 * `periode` identifie le mois ; idempotent (AMORTISSEMENT, `${assetId}:${YYYY-MM}`).
 */
export async function postAmortissementTx(
  txRecu: Prisma.TransactionClient,
  fixedAssetId: string,
  periode: Date,
  opts: OptsDoc = {},
) {
  const { db: tx, organizationId } = await clientComptable(txRecu, opts.organizationId);
  const asset = await tx.fixedAsset.findUniqueOrThrow({ where: { id: fixedAssetId } });
  const agg = await tx.journalLine.aggregate({
    _sum: { credit: true },
    // L2B-29 : une dotation contrepassée (corrigée) ne compte plus dans le cumul — sa contrepassation (CONTREPASSATION)
    // n'y entrait déjà pas. Préfixe « id: » pour ne jamais prendre la dotation d'une autre immobilisation.
    where: { accountId: asset.compteAmortCumuleId, journalEntry: { sourceType: "AMORTISSEMENT", sourceId: { startsWith: `${fixedAssetId}:` }, reversedBy: null } },
  });
  const cumul = new D(agg._sum.credit ?? 0);
  const montant = montantAmortissementMensuel(asset, cumul);
  if (montant.lessThanOrEqualTo(ZERO)) throw new PostingError("Immobilisation entièrement amortie pour cette période.");
  // L2B-29 : mois du jour comptable de Québec (getMonth() du conteneur UTC classait le soir du 31 au mois suivant).
  const periodeLabel = jourComptable(periode).toISOString().slice(0, 7);
  return postEntryTx(tx, {
    organizationId,
    date: periode,
    description: `Amortissement ${asset.nom} (${periodeLabel})`,
    sourceType: "AMORTISSEMENT",
    sourceId: `${fixedAssetId}:${periodeLabel}`,
    createdById: opts.createdById,
    lignes: [
      { accountId: asset.compteDotationId, debit: montant, description: "Dotation aux amortissements" },
      { accountId: asset.compteAmortCumuleId, credit: montant, description: "Amortissement cumulé" },
    ],
  });
}

export const postPaymentRecu = (db: PrismaClient, paymentId: string, opts?: OptsDoc) =>
  db.$transaction((tx) => postPaymentRecuTx(tx, paymentId, opts));
export const postPaymentEmis = (db: PrismaClient, paymentId: string, opts?: OptsDoc) =>
  db.$transaction((tx) => postPaymentEmisTx(tx, paymentId, opts));
