import { Prisma } from "@prisma/client";
import { clientComptable } from "./posting";
import { COMPTES } from "./chart";
import { jourComptable } from "@/lib/fuseau-quebec";

/**
 * Rapports comptables — lecture seule sur le grand livre (écritures COMPTABILISE).
 * Conventions de solde :
 *   ACTIF / CHARGES : solde « naturel » = Σdébit − Σcrédit
 *   PASSIF / CAPITAUX / PRODUITS : solde « naturel » = Σcrédit − Σdébit
 * Étape 7 (lot 3) : chaque rapport lit UNE organisation — `organizationId` (dernier argument), sinon
 * celle du client enveloppé, sinon l'organisation active (client brut = comportement d'avant).
 */

type Db = Prisma.TransactionClient;
import { getOrgId } from "@/lib/organisation/contexte"; // lot 4 : projets de l'organisation active
const D = (v: Prisma.Decimal | number | string = 0) => new Prisma.Decimal(v);
const ZERO = D(0);

interface PeriodeOpts {
  dateFrom?: Date;
  dateTo?: Date;
}

function entryFilter(opts: PeriodeOpts): Prisma.JournalLineWhereInput {
  const date: Prisma.DateTimeFilter = {};
  if (opts.dateFrom) date.gte = opts.dateFrom;
  if (opts.dateTo) date.lte = opts.dateTo;
  return { journalEntry: { statut: "COMPTABILISE", ...(opts.dateFrom || opts.dateTo ? { date } : {}) } };
}

async function sommesParCompte(db: Db, where: Prisma.JournalLineWhereInput) {
  const rows = await db.journalLine.groupBy({ by: ["accountId"], _sum: { debit: true, credit: true }, where });
  const map = new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
  for (const r of rows) map.set(r.accountId, { debit: D(r._sum.debit ?? 0), credit: D(r._sum.credit ?? 0) });
  return map;
}

export interface LigneRapport {
  numero: string;
  nom: string;
  type: string;
  montant: Prisma.Decimal;
}

// ── Balance de vérification ──────────────────────────────────────────────────
export async function balanceVerification(dbRecu: Db, opts: PeriodeOpts = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const sums = await sommesParCompte(db, entryFilter(opts));
  const comptes = await db.account.findMany({ orderBy: { numero: "asc" } });
  const rows: { numero: string; nom: string; type: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[] = [];
  let totalDebit = ZERO;
  let totalCredit = ZERO;
  for (const a of comptes) {
    const s = sums.get(a.id);
    if (!s) continue;
    const net = s.debit.minus(s.credit);
    if (net.isZero()) continue;
    const debit = net.isPositive() ? net : ZERO;
    const credit = net.isNegative() ? net.negated() : ZERO;
    rows.push({ numero: a.numero, nom: a.nom, type: a.type, debit, credit });
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
  }
  return { rows, totalDebit, totalCredit, equilibre: totalDebit.equals(totalCredit) };
}

// ── État des résultats ───────────────────────────────────────────────────────
export async function etatResultats(dbRecu: Db, opts: PeriodeOpts = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const sums = await sommesParCompte(db, entryFilter(opts));
  const comptes = await db.account.findMany({ where: { type: { in: ["PRODUITS", "CHARGES"] } }, orderBy: { numero: "asc" } });
  const produits: LigneRapport[] = [];
  const charges: LigneRapport[] = [];
  let totalProduits = ZERO;
  let totalCharges = ZERO;
  for (const a of comptes) {
    const s = sums.get(a.id);
    if (!s) continue;
    if (a.type === "PRODUITS") {
      const m = s.credit.minus(s.debit);
      if (!m.isZero()) { produits.push({ numero: a.numero, nom: a.nom, type: a.type, montant: m }); totalProduits = totalProduits.plus(m); }
    } else {
      const m = s.debit.minus(s.credit);
      if (!m.isZero()) { charges.push({ numero: a.numero, nom: a.nom, type: a.type, montant: m }); totalCharges = totalCharges.plus(m); }
    }
  }
  return { produits, charges, totalProduits, totalCharges, resultatNet: totalProduits.minus(totalCharges) };
}

// ── Bilan ────────────────────────────────────────────────────────────────────
export async function bilan(dbRecu: Db, opts: { dateTo?: Date } = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const where = entryFilter({ dateTo: opts.dateTo });
  const sums = await sommesParCompte(db, where);
  const comptes = await db.account.findMany({ orderBy: { numero: "asc" } });
  const actif: LigneRapport[] = [];
  const passif: LigneRapport[] = [];
  const capitaux: LigneRapport[] = [];
  let totalActif = ZERO, totalPassif = ZERO, totalCapitaux = ZERO, totalProduits = ZERO, totalCharges = ZERO;
  for (const a of comptes) {
    const s = sums.get(a.id);
    if (!s) continue;
    if (a.type === "ACTIF") {
      const m = s.debit.minus(s.credit);
      if (!m.isZero()) { actif.push({ numero: a.numero, nom: a.nom, type: a.type, montant: m }); totalActif = totalActif.plus(m); }
    } else if (a.type === "PASSIF") {
      const m = s.credit.minus(s.debit);
      if (!m.isZero()) { passif.push({ numero: a.numero, nom: a.nom, type: a.type, montant: m }); totalPassif = totalPassif.plus(m); }
    } else if (a.type === "CAPITAUX") {
      const m = s.credit.minus(s.debit);
      if (!m.isZero()) { capitaux.push({ numero: a.numero, nom: a.nom, type: a.type, montant: m }); totalCapitaux = totalCapitaux.plus(m); }
    } else if (a.type === "PRODUITS") {
      totalProduits = totalProduits.plus(s.credit.minus(s.debit));
    } else if (a.type === "CHARGES") {
      totalCharges = totalCharges.plus(s.debit.minus(s.credit));
    }
  }
  // Résultat de l'exercice non encore fermé → capitaux propres
  const resultatNet = totalProduits.minus(totalCharges);
  const totalCapitauxAvecResultat = totalCapitaux.plus(resultatNet);
  const totalPassifEtCapitaux = totalPassif.plus(totalCapitauxAvecResultat);
  return {
    actif, passif, capitaux,
    totalActif, totalPassif, totalCapitaux, resultatNet,
    totalCapitauxAvecResultat, totalPassifEtCapitaux,
    ecart: totalActif.minus(totalPassifEtCapitaux),
    equilibre: totalActif.equals(totalPassifEtCapitaux),
  };
}

// ── Sommaire TPS / TVQ ───────────────────────────────────────────────────────
/** Écritures de remise de taxes (et leurs contrepassations) : ni taxe perçue ni CTI/RTI (L2B-20). */
const ECRITURE_REMISE: Prisma.JournalEntryWhereInput = {
  OR: [{ sourceType: "REMISE_TAXES" }, { reversalOf: { is: { sourceType: "REMISE_TAXES" } } }],
};

export async function sommaireTaxes(dbRecu: Db, opts: PeriodeOpts = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const periode = entryFilter(opts).journalEntry as Prisma.JournalEntryWhereInput;
  const [sums, sumsRemises] = await Promise.all([
    sommesParCompte(db, { journalEntry: { ...periode, NOT: ECRITURE_REMISE } }),
    sommesParCompte(db, { journalEntry: { ...periode, ...ECRITURE_REMISE } }),
  ]);
  const comptes = await db.account.findMany({ where: { numero: { in: ["2200", "2210", "1300", "1310"] } } });
  const byNum = new Map(comptes.map((a) => [a.numero, a.id]));
  const credAcc = (n: string) => { const s = sums.get(byNum.get(n)!); return s ? s.credit.minus(s.debit) : ZERO; };
  const debAcc = (n: string) => { const s = sums.get(byNum.get(n)!); return s ? s.debit.minus(s.credit) : ZERO; };
  const tpsPercue = credAcc("2200");
  const tvqPercue = credAcc("2210");
  const cti = debAcc("1300");
  const rti = debAcc("1310");
  const tpsNette = tpsPercue.minus(cti);
  const tvqNette = tvqPercue.minus(rti);
  // Remises de la période, à part : ce qui a soldé les comptes de taxes (négatif = remboursement reçu).
  let remises = ZERO;
  for (const n of ["2200", "2210", "1300", "1310"]) {
    const s = sumsRemises.get(byNum.get(n)!);
    if (s) remises = remises.plus(s.debit.minus(s.credit));
  }
  return { tpsPercue, tvqPercue, cti, rti, tpsNette, tvqNette, aRemettre: tpsNette.plus(tvqNette), remises };
}

// ── Rentabilité par projet (job costing) ─────────────────────────────────────
export async function rentabiliteProjets(dbRecu: Db, opts: { projectId?: string } = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const lignes = await db.journalLine.findMany({
    where: { projectId: opts.projectId ?? { not: null }, journalEntry: { statut: "COMPTABILISE" } },
    select: { projectId: true, debit: true, credit: true, account: { select: { type: true } } },
  });
  const map = new Map<string, { produits: Prisma.Decimal; charges: Prisma.Decimal }>();
  for (const l of lignes) {
    if (!l.projectId) continue;
    const cur = map.get(l.projectId) ?? { produits: ZERO, charges: ZERO };
    if (l.account.type === "PRODUITS") cur.produits = cur.produits.plus(D(l.credit).minus(D(l.debit)));
    else if (l.account.type === "CHARGES") cur.charges = cur.charges.plus(D(l.debit).minus(D(l.credit)));
    map.set(l.projectId, cur);
  }
  const projets = await db.project.findMany({ where: { id: { in: [...map.keys()] }, organizationId: await getOrgId() }, select: { id: true, name: true, secteur: true } });
  const nameById = new Map(projets.map((p) => [p.id, p]));
  return [...map.entries()].map(([projectId, v]) => ({
    projectId,
    nom: nameById.get(projectId)?.name ?? "—",
    secteur: nameById.get(projectId)?.secteur ?? null,
    produits: v.produits,
    charges: v.charges,
    marge: v.produits.minus(v.charges),
  }));
}

// ── Âge des comptes clients (AR) ─────────────────────────────────────────────
function bucketAge(jours: number): "courant" | "j1_30" | "j31_60" | "j61_90" | "j90_plus" {
  if (jours <= 0) return "courant";
  if (jours <= 30) return "j1_30";
  if (jours <= 60) return "j31_60";
  if (jours <= 90) return "j61_90";
  return "j90_plus";
}

/**
 * L2B-28 — âge « au » une date : seules les factures datées au plus tard ce jour-là et les paiements faits au plus tard
 * ce jour-là comptent (un paiement de janvier ne réduit pas l'âge au 31 décembre). Les soldes NÉGATIFS (trop-perçu,
 * note de crédit non remboursée) sont montrés dans « credit » et entrent dans le total : la ligne de contrôle compare
 * ce total au solde du compte de contrôle (1100 clients, 2000 fournisseurs) au même jour ; écart ≠ 0 = à vérifier.
 */
function finJourAsOf(asOf: Date): Date {
  // Jour comptable de Québec (minuit UTC = ce jour-là), fin de ce jour en UTC : les pièces sont à midi ou minuit UTC.
  return new Date(`${jourComptable(asOf).toISOString().slice(0, 10)}T23:59:59.999Z`);
}

async function soldeCompteAu(db: Db, numero: string, fin: Date, sens: "debit" | "credit"): Promise<Prisma.Decimal | null> {
  const compte = await db.account.findFirst({ where: { numero }, select: { id: true } });
  if (!compte) return null;
  const agg = await db.journalLine.aggregate({
    _sum: { debit: true, credit: true },
    where: { accountId: compte.id, journalEntry: { statut: "COMPTABILISE", date: { lte: fin } } },
  });
  const net = D(agg._sum.debit ?? 0).minus(D(agg._sum.credit ?? 0));
  return sens === "debit" ? net : net.negated();
}

type Piece = { numero: string; nom: string; total: Prisma.Decimal; date: Date; dateEcheance: Date | null; payments: { montant: Prisma.Decimal }[] };

function vieillir(pieces: Piece[], asOf: Date) {
  const rows: { numero: string; nom: string; total: Prisma.Decimal; du: Prisma.Decimal; bucket: string }[] = [];
  const totaux = { courant: ZERO, j1_30: ZERO, j31_60: ZERO, j61_90: ZERO, j90_plus: ZERO, credit: ZERO } as Record<string, Prisma.Decimal>;
  for (const f of pieces) {
    const paye = f.payments.reduce((s, p) => s.plus(D(p.montant)), ZERO);
    const du = D(f.total).minus(paye);
    if (du.isZero()) continue;
    const ref = f.dateEcheance ?? f.date;
    const b = du.isNegative() ? "credit" : bucketAge(Math.floor((asOf.getTime() - ref.getTime()) / 86400000));
    rows.push({ numero: f.numero, nom: f.nom, total: D(f.total), du, bucket: b });
    totaux[b] = totaux[b].plus(du);
  }
  const totalDu = Object.values(totaux).reduce((s, v) => s.plus(v), ZERO);
  return { rows, totaux, totalDu };
}

export async function ageClients(dbRecu: Db, opts: { asOf?: Date } = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const asOf = opts.asOf ?? new Date();
  const fin = finJourAsOf(asOf);
  // ANNULEE exclue : son écriture est contrepassée (le 1100 ne la porte plus).
  const factures = await db.invoice.findMany({
    where: { statut: { in: ["ENVOYEE", "EN_RETARD", "PAYEE"] }, date: { lte: fin } },
    include: { client: { select: { name: true } }, payments: { where: { date: { lte: fin } }, select: { montant: true } } },
  });
  const r = vieillir(factures.map((f) => ({ ...f, nom: f.client.name })), asOf);
  const soldeCompte = await soldeCompteAu(db, COMPTES.CLIENTS, fin, "debit");
  return {
    rows: r.rows.map(({ nom, ...x }) => ({ ...x, client: nom })),
    totaux: r.totaux,
    totalDu: r.totalDu,
    controle: { compte: COMPTES.CLIENTS, soldeCompte, ecart: soldeCompte ? r.totalDu.minus(soldeCompte) : null },
  };
}

export async function ageFournisseurs(dbRecu: Db, opts: { asOf?: Date } = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const asOf = opts.asOf ?? new Date();
  const fin = finJourAsOf(asOf);
  const factures = await db.bill.findMany({
    where: { statut: { in: ["A_PAYER", "EN_RETARD", "PAYEE"] }, date: { lte: fin } },
    include: { vendor: { select: { nom: true } }, payments: { where: { date: { lte: fin } }, select: { montant: true } } },
  });
  const r = vieillir(factures.map((f) => ({ ...f, nom: f.vendor.nom })), asOf);
  const soldeCompte = await soldeCompteAu(db, COMPTES.FOURNISSEURS, fin, "credit");
  return {
    rows: r.rows.map(({ nom, ...x }) => ({ ...x, fournisseur: nom })),
    totaux: r.totaux,
    totalDu: r.totalDu,
    controle: { compte: COMPTES.FOURNISSEURS, soldeCompte, ecart: soldeCompte ? r.totalDu.minus(soldeCompte) : null },
  };
}

// ── Grand livre (mouvements d'un compte) ─────────────────────────────────────
export async function grandLivre(dbRecu: Db, accountId: string, opts: PeriodeOpts = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const lignes = await db.journalLine.findMany({
    where: { accountId, ...entryFilter(opts) },
    include: { journalEntry: { select: { numero: true, date: true, description: true } } },
    // Date, puis numéro d'écriture et ordre de ligne : ordre stable (sinon les écritures du même jour
    // sortaient dans un ordre arbitraire, et le solde courant changeait d'un affichage à l'autre).
    orderBy: [{ journalEntry: { date: "asc" } }, { journalEntry: { numero: "asc" } }, { ordre: "asc" }],
  });
  let solde = ZERO;
  const mouvements = lignes.map((l) => {
    solde = solde.plus(D(l.debit)).minus(D(l.credit));
    return {
      date: l.journalEntry.date,
      numero: l.journalEntry.numero,
      description: l.description ?? l.journalEntry.description,
      debit: D(l.debit),
      credit: D(l.credit),
      solde,
    };
  });
  return { mouvements, soldeFinal: solde };
}

// ── Flux de trésorerie (méthode directe, par type d'opération) ───────────────
const FLUX_LABELS: Record<string, string> = {
  PAIEMENT_RECU: "Encaissements clients",
  PAIEMENT_EMIS: "Paiements fournisseurs",
  DEPENSE: "Dépenses payées",
  DEPENSE_FIXE: "Dépenses fixes",
  REMISE_TAXES: "Remises de taxes",
  OUVERTURE: "Solde d'ouverture (écriture)",
  MANUEL: "Écritures manuelles",
  CONTREPASSATION: "Contrepassations",
};

export async function fluxTresorerie(dbRecu: Db, opts: PeriodeOpts = {}, organizationId?: string) {
  const { db } = await clientComptable(dbRecu, organizationId);
  const comptes = await db.account.findMany({
    where: { sousType: "Trésorerie" },
    orderBy: { numero: "asc" },
  });
  const cashIds = comptes.map((c) => c.id);

  // Solde d'ouverture : tous les mouvements comptabilisés avant la période.
  let ouverture = ZERO;
  if (opts.dateFrom) {
    const avant = await db.journalLine.aggregate({
      _sum: { debit: true, credit: true },
      where: {
        accountId: { in: cashIds },
        journalEntry: { statut: "COMPTABILISE", date: { lt: opts.dateFrom } },
      },
    });
    ouverture = D(avant._sum?.debit ?? 0).minus(D(avant._sum?.credit ?? 0));
  }

  const lignes = await db.journalLine.findMany({
    where: { accountId: { in: cashIds }, ...entryFilter(opts) },
    include: { journalEntry: { select: { sourceType: true } } },
  });

  const parCategorie = new Map<string, Prisma.Decimal>();
  let variation = ZERO;
  for (const l of lignes) {
    const net = D(l.debit).minus(D(l.credit));
    const key = l.journalEntry.sourceType;
    parCategorie.set(key, (parCategorie.get(key) ?? ZERO).plus(net));
    variation = variation.plus(net);
  }

  const categories = Array.from(parCategorie.entries())
    .map(([sourceType, net]) => ({
      sourceType,
      label: FLUX_LABELS[sourceType] ?? sourceType,
      net,
    }))
    .sort((a, b) => Number(b.net.abs()) - Number(a.net.abs()));

  // Solde de fin par compte de trésorerie (à la date de fin).
  const soldesComptes = await Promise.all(
    comptes.map(async (c) => {
      const agg = await db.journalLine.aggregate({
        _sum: { debit: true, credit: true },
        where: {
          accountId: c.id,
          journalEntry: {
            statut: "COMPTABILISE",
            ...(opts.dateTo ? { date: { lte: opts.dateTo } } : {}),
          },
        },
      });
      return {
        numero: c.numero,
        nom: c.nom,
        solde: D(agg._sum?.debit ?? 0).minus(D(agg._sum?.credit ?? 0)),
      };
    }),
  );

  return {
    ouverture,
    entrees: categories.filter((c) => c.net.isPositive() && !c.net.isZero()),
    sorties: categories.filter((c) => c.net.isNegative()),
    variation,
    cloture: ouverture.plus(variation),
    soldesComptes,
  };
}
