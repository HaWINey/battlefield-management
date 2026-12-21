import { Prisma } from "@prisma/client";
import { clientComptable } from "./posting";
import { sommaireTaxes } from "./reports";
import { trimestreRemise } from "./operations";
import { bornesTrimestre, etatTrimestre, type Trimestre } from "./tableau-bord";

/**
 * Déclaration TPS/TVQ « prête à recopier » (lot 6, L6-09, sans la table de suivi) : les montants d'un trimestre dans
 * l'ordre du formulaire de Revenu Québec (ventes, TPS perçue, CTI, TPS nette, TVQ perçue, RTI, TVQ nette, net à remettre
 * ou remboursement), tirés du grand livre, avec le détail vérifiable (écritures par compte).
 *
 * LECTURE SEULEMENT : rien n'est transmis à Revenu Québec, rien n'est comptabilisé. Les numéros de lignes du formulaire
 * ne sont PAS affichés tant que le comptable ne les a pas confirmés (fiche L6-09) : seulement l'ordre et les libellés.
 * Les écritures de remise de taxes (et leurs contrepassations) sont exclues comme dans `sommaireTaxes`.
 */

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);

export const COMPTES_DECLARATION = [
  { numero: "2200", cle: "tpsPercue", libelle: "TPS perçue (2200)", sens: "credit" },
  { numero: "1300", cle: "cti", libelle: "CTI — TPS payée sur les achats (1300)", sens: "debit" },
  { numero: "2210", cle: "tvqPercue", libelle: "TVQ perçue (2210)", sens: "credit" },
  { numero: "1310", cle: "rti", libelle: "RTI — TVQ payée sur les achats (1310)", sens: "debit" },
] as const;

export interface CaseDeclaration {
  cle: "ventes" | "tpsPercue" | "cti" | "tpsNette" | "tvqPercue" | "rti" | "tvqNette" | "net";
  libelle: string;
  montant: number;
  /** Ligne calculée (somme / différence des précédentes), à recopier telle quelle. */
  calculee?: boolean;
}

export interface MontantsDeclaration {
  ventes: Prisma.Decimal.Value;
  tpsPercue: Prisma.Decimal.Value;
  cti: Prisma.Decimal.Value;
  tvqPercue: Prisma.Decimal.Value;
  rti: Prisma.Decimal.Value;
}

const cents = (v: Prisma.Decimal) => Number(v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP));

/**
 * Cases dans l'ordre du formulaire. Fonction pure : chaque montant est arrondi au cent AVANT les différences, pour que
 * les lignes nettes égalent exactement ce qu'on recopie (perçue − CTI au cent près). `net` > 0 = à remettre,
 * < 0 = remboursement.
 */
export function casesDeclaration(m: MontantsDeclaration): { cases: CaseDeclaration[]; net: number; sens: "remettre" | "remboursement" | "nul" } {
  const v = (x: Prisma.Decimal.Value) => D(cents(D(x)));
  const ventes = v(m.ventes);
  const tps = v(m.tpsPercue);
  const cti = v(m.cti);
  const tvq = v(m.tvqPercue);
  const rti = v(m.rti);
  const tpsNette = tps.minus(cti);
  const tvqNette = tvq.minus(rti);
  const net = tpsNette.plus(tvqNette);
  const cases: CaseDeclaration[] = [
    { cle: "ventes", libelle: "Ventes et autres revenus (produits du trimestre, avant taxes)", montant: cents(ventes) },
    { cle: "tpsPercue", libelle: "TPS perçue ou à percevoir", montant: cents(tps) },
    { cle: "cti", libelle: "Crédits de taxe sur les intrants (CTI)", montant: cents(cti) },
    { cle: "tpsNette", libelle: "TPS nette (perçue − CTI)", montant: cents(tpsNette), calculee: true },
    { cle: "tvqPercue", libelle: "TVQ perçue ou à percevoir", montant: cents(tvq) },
    { cle: "rti", libelle: "Remboursements de la taxe sur les intrants (RTI)", montant: cents(rti) },
    { cle: "tvqNette", libelle: "TVQ nette (perçue − RTI)", montant: cents(tvqNette), calculee: true },
    { cle: "net", libelle: net.isNegative() ? "Remboursement demandé (TPS + TVQ nettes)" : "Montant net à remettre (TPS + TVQ nettes)", montant: cents(net), calculee: true },
  ];
  return { cases, net: cents(net), sens: net.isZero() ? "nul" : net.isNegative() ? "remboursement" : "remettre" };
}

/** Écritures de remise de taxes (et contrepassations d'une remise) : exclues, comme dans `sommaireTaxes`. */
const PAS_UNE_REMISE: Prisma.JournalEntryWhereInput = {
  NOT: { OR: [{ sourceType: "REMISE_TAXES" }, { reversalOf: { is: { sourceType: "REMISE_TAXES" } } }] },
};

export interface LigneDetail {
  entryId: string;
  numero: string;
  date: string;
  description: string;
  debit: number;
  credit: number;
}

export interface DeclarationTaxes {
  periode: string;
  label: string;
  du: string;
  au: string;
  echeance: string;
  etat: Trimestre["etat"];
  cases: CaseDeclaration[];
  net: number;
  sens: "remettre" | "remboursement" | "nul";
  /** Détail vérifiable : écritures comptabilisées de chaque compte de taxes (hors remises), dans le trimestre. */
  detail: { numero: string; libelle: string; total: number; lignes: LigneDetail[]; tronque: boolean }[];
  /** Ventes par compte de produits (le total = la case « ventes »). */
  ventesParCompte: { numero: string; nom: string; montant: number }[];
  /** Remise déjà enregistrée au grand livre pour ce trimestre (active), sinon null. */
  remise: { id: string; numero: string; date: string } | null;
  /** Contrôles : pièces en brouillon datées dans le trimestre (pas encore dans le grand livre, donc pas dans les montants). */
  controles: { facturesBrouillon: number; facturesFournisseurBrouillon: number; ecrituresBrouillon: number };
}

const MAX_LIGNES = 300;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Déclaration d'un trimestre « AAAA-Tn » (lève PostingError si le format est invalide). */
export async function declarationTaxes(dbRecu: Db, periode: string, maintenant: Date = new Date(), organizationId?: string): Promise<DeclarationTaxes> {
  const t = trimestreRemise(periode);
  const { echeance } = bornesTrimestre(t.annee, t.numero);
  const { db } = await clientComptable(dbRecu, organizationId);
  const dans = { gte: t.de, lte: t.a };
  const ecritures: Prisma.JournalEntryWhereInput = { statut: "COMPTABILISE", date: dans, ...PAS_UNE_REMISE };

  const comptes = await db.account.findMany({
    where: { OR: [{ numero: { in: COMPTES_DECLARATION.map((c) => c.numero) } }, { type: "PRODUITS" }] },
    select: { id: true, numero: true, nom: true, type: true },
    orderBy: { numero: "asc" },
  });
  const idDe = new Map(comptes.map((c) => [c.numero, c.id]));
  const produits = comptes.filter((c) => c.type === "PRODUITS");

  const [s, ventesRows, lignesTaxes, remise, facturesBrouillon, facturesFournisseurBrouillon, ecrituresBrouillon] = await Promise.all([
    sommaireTaxes(db, { dateFrom: t.de, dateTo: t.a }),
    db.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: produits.map((p) => p.id) }, journalEntry: ecritures }, _sum: { debit: true, credit: true } }),
    Promise.all(
      COMPTES_DECLARATION.map((c) =>
        // Compte absent du plan comptable : aucune ligne (identifiant qui ne correspond à rien).
        db.journalLine.findMany({
          where: { accountId: idDe.get(c.numero) ?? "__compte_absent__", journalEntry: ecritures },
          select: { debit: true, credit: true, description: true, journalEntry: { select: { id: true, numero: true, date: true, description: true } } },
          orderBy: [{ journalEntry: { date: "asc" } }, { journalEntry: { numero: "asc" } }],
          take: MAX_LIGNES + 1,
        }),
      ),
    ),
    db.journalEntry.findFirst({
      where: { sourceType: "REMISE_TAXES", sourceId: t.periode, statut: "COMPTABILISE", reversalOfId: null, reversedBy: null },
      select: { id: true, numero: true, date: true },
    }),
    db.invoice.count({ where: { statut: "BROUILLON", date: dans } }),
    db.bill.count({ where: { statut: "BROUILLON", date: dans } }),
    db.journalEntry.count({ where: { statut: "BROUILLON", date: dans } }),
  ]);

  const nomDe = new Map(produits.map((p) => [p.id, p]));
  const ventesParCompte = ventesRows
    .map((r) => ({ numero: nomDe.get(r.accountId)?.numero ?? "", nom: nomDe.get(r.accountId)?.nom ?? "", montant: cents(D(r._sum.credit ?? 0).minus(D(r._sum.debit ?? 0))) }))
    .filter((r) => r.montant !== 0)
    .sort((a, b) => a.numero.localeCompare(b.numero));
  const ventes = ventesRows.reduce((acc, r) => acc.plus(D(r._sum.credit ?? 0).minus(D(r._sum.debit ?? 0))), ZERO);

  const { cases, net, sens } = casesDeclaration({ ventes, tpsPercue: s.tpsPercue, cti: s.cti, tvqPercue: s.tvqPercue, rti: s.rti });
  const detail = COMPTES_DECLARATION.map((c, i) => {
    const rows = lignesTaxes[i];
    const gardees = rows.slice(0, MAX_LIGNES);
    return {
      numero: c.numero,
      libelle: c.libelle,
      // Total sur TOUTES les lignes du compte (sommaireTaxes), même si la liste est tronquée.
      total: cases.find((x) => x.cle === c.cle)?.montant ?? 0,
      tronque: rows.length > MAX_LIGNES,
      lignes: gardees.map((l) => ({
        entryId: l.journalEntry.id,
        numero: l.journalEntry.numero,
        date: ymd(l.journalEntry.date),
        description: l.description ?? l.journalEntry.description,
        debit: cents(D(l.debit)),
        credit: cents(D(l.credit)),
      })),
    };
  });

  return {
    periode: t.periode,
    label: `T${t.numero} ${t.annee}`,
    du: ymd(t.de),
    au: ymd(t.a),
    echeance: ymd(echeance),
    etat: etatTrimestre(t.annee, t.numero, maintenant),
    cases,
    net,
    sens,
    detail,
    ventesParCompte,
    remise: remise ? { id: remise.id, numero: remise.numero, date: ymd(remise.date) } : null,
    controles: { facturesBrouillon, facturesFournisseurBrouillon, ecrituresBrouillon },
  };
}
