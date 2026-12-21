import { Prisma, type PrismaClient, type JournalEntry, type SourceType, type JournalStatut } from "@prisma/client";
import { getOrgId, organisationDuClient, prismaPourOrg } from "@/lib/organisation/contexte";
import { jourComptable } from "@/lib/fuseau-quebec";

/**
 * Moteur de comptabilisation en partie double.
 *
 * Règles non négociables :
 *  - une écriture COMPTABILISE comporte ≥ 2 lignes et Σ débits = Σ crédits (au cent) ;
 *  - chaque ligne porte un débit OU un crédit (jamais les deux, jamais zéro), positif ;
 *  - tout est en Decimal (jamais de float) ;
 *  - création atomique (transaction) avec numérotation séquentielle ;
 *  - idempotence par (sourceType, sourceId) : rejouer ne crée pas de doublon ;
 *  - immuabilité : pas de modification d'une écriture comptabilisée — on contrepasse ;
 *  - multi-entreprise (étape 7, lot 3) : tout se passe dans UNE organisation — celle donnée
 *    (`organizationId`), sinon celle du tx enveloppé par prismaPourOrg, sinon getOrgId(). Comptes,
 *    période fermée, idempotence et séquence EJ- sont ceux de cette organisation ; l'écriture et ses
 *    lignes portent son organizationId.
 */

/** Organisation de l'opération : explicite, sinon celle du client enveloppé, sinon l'organisation active. */
export async function organisationComptable(tx: object, organizationId?: string | null): Promise<string> {
  return organizationId || organisationDuClient(tx) || (await getOrgId());
}

/** Le tx reçu, enveloppé pour l'organisation (les modèles comptables reçoivent organizationId). */
function dansOrg(tx: Prisma.TransactionClient, organizationId: string): Prisma.TransactionClient {
  return prismaPourOrg(tx as PrismaClient, organizationId) as unknown as Prisma.TransactionClient;
}

/**
 * Client (ou tx) reçu par une fonction comptable → le même, enveloppé pour son organisation
 * (explicite, sinon celle du client enveloppé, sinon l'organisation active). Un appelant qui passe le
 * client brut de lib/prisma garde donc le comportement d'avant (organisation active).
 */
export async function clientComptable<T extends Prisma.TransactionClient | PrismaClient>(
  db: T,
  organizationId?: string | null,
): Promise<{ db: T; organizationId: string }> {
  const org = await organisationComptable(db, organizationId);
  return { db: prismaPourOrg(db as PrismaClient, org) as unknown as T, organizationId: org };
}

export type Money = Prisma.Decimal | number | string;

const D = Prisma.Decimal;
const ZERO = new D(0);

export interface LineInput {
  accountId: string;
  debit?: Money;
  credit?: Money;
  description?: string | null;
  projectId?: string | null;
  taxCodeId?: string | null;
}

export interface PostEntryInput {
  date: Date;
  description: string;
  sourceType?: SourceType;
  sourceId?: string | null;
  statut?: JournalStatut; // défaut COMPTABILISE
  createdById?: string | null;
  lignes: LineInput[];
  /** Organisation (défaut : celle du tx enveloppé, sinon l'organisation active). */
  organizationId?: string;
}

/** Erreur métier de comptabilisation (équilibre, structure de ligne…). */
export class PostingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostingError";
  }
}

function toDecimal(v: Money | undefined | null): Prisma.Decimal {
  if (v === undefined || v === null || v === "") return ZERO;
  const d = new D(v);
  if (d.isNaN() || !d.isFinite()) throw new PostingError(`Montant invalide : ${v}`);
  return d.toDecimalPlaces(2);
}

interface NormalizedLine {
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  description: string | null;
  projectId: string | null;
  taxCodeId: string | null;
  ordre: number;
}

/**
 * Valide et normalise les lignes. Lève PostingError si invalide.
 * `requireBalance` : exige Σ débits = Σ crédits (vrai pour une écriture comptabilisée).
 * Fonction pure — testable sans base de données.
 */
export function validateLines(
  lignes: LineInput[],
  requireBalance = true,
): { lignes: NormalizedLine[]; totalDebit: Prisma.Decimal; totalCredit: Prisma.Decimal } {
  if (!Array.isArray(lignes) || lignes.length < 2) {
    throw new PostingError("Une écriture doit comporter au moins 2 lignes.");
  }

  let totalDebit = ZERO;
  let totalCredit = ZERO;
  const normalized: NormalizedLine[] = lignes.map((l, i) => {
    if (!l.accountId) throw new PostingError(`Ligne ${i + 1} : compte manquant.`);
    const debit = toDecimal(l.debit);
    const credit = toDecimal(l.credit);
    if (debit.isNegative() || credit.isNegative()) {
      throw new PostingError(`Ligne ${i + 1} : les montants doivent être positifs.`);
    }
    const hasDebit = debit.greaterThan(ZERO);
    const hasCredit = credit.greaterThan(ZERO);
    if (hasDebit && hasCredit) {
      throw new PostingError(`Ligne ${i + 1} : une ligne porte un débit OU un crédit, pas les deux.`);
    }
    if (!hasDebit && !hasCredit) {
      throw new PostingError(`Ligne ${i + 1} : montant nul (ni débit ni crédit).`);
    }
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    return {
      accountId: l.accountId,
      debit,
      credit,
      description: l.description ?? null,
      projectId: l.projectId ?? null,
      taxCodeId: l.taxCodeId ?? null,
      ordre: i,
    };
  });

  if (totalDebit.lessThanOrEqualTo(ZERO)) {
    throw new PostingError("Le total de l'écriture doit être supérieur à 0.");
  }
  if (requireBalance && !totalDebit.equals(totalCredit)) {
    throw new PostingError(
      `Écriture déséquilibrée : débits ${totalDebit.toFixed(2)} ≠ crédits ${totalCredit.toFixed(2)} (écart ${totalDebit.minus(totalCredit).toFixed(2)}).`,
    );
  }
  return { lignes: normalized, totalDebit, totalCredit };
}

/** Incrémente atomiquement un compteur de séquence et renvoie la nouvelle valeur. */
export async function nextSequence(tx: Prisma.TransactionClient, key: string, organizationId?: string): Promise<number> {
  const org = await organisationComptable(tx, organizationId);
  const row = await dansOrg(tx, org).acctSequence.upsert({
    where: { organizationId_key: { organizationId: org, key } },
    create: { organizationId: org, key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return row.value;
}

export async function nextJournalNumero(tx: Prisma.TransactionClient, organizationId?: string): Promise<string> {
  const n = await nextSequence(tx, "journal", organizationId);
  return `EJ-${String(n).padStart(6, "0")}`;
}

/** Date de clôture courante (la plus récente) de l'organisation, ou null si aucune période n'est fermée. */
export async function getClotureDate(tx: Prisma.TransactionClient, organizationId?: string): Promise<Date | null> {
  const org = await organisationComptable(tx, organizationId);
  const row = await dansOrg(tx, org).periodClosing.findFirst({ orderBy: { dateCloture: "desc" }, select: { dateCloture: true } });
  return row?.dateCloture ?? null;
}

/** Lève PostingError si `date` tombe dans une période fermée. */
export async function assertPeriodeOuverte(tx: Prisma.TransactionClient, date: Date, organizationId?: string): Promise<void> {
  const cloture = await getClotureDate(tx, organizationId);
  if (cloture && date <= cloture) {
    throw new PostingError(`Période fermée : aucune écriture datée au ${cloture.toISOString().slice(0, 10)} ou avant. Comptabilisez à une date ultérieure.`);
  }
}

/** Lève PostingError si un compte des lignes n'existe pas ou est inactif (étape 0 R2). */
export async function assertComptesActifs(tx: Prisma.TransactionClient, accountIds: string[], organizationId?: string): Promise<void> {
  const ids = [...new Set(accountIds)];
  // Compte d'une autre organisation = introuvable (jamais d'écriture qui mélange deux organisations).
  const comptes = await dansOrg(tx, await organisationComptable(tx, organizationId)).account.findMany({ where: { id: { in: ids } }, select: { id: true, numero: true, actif: true } });
  const trouves = new Map(comptes.map((c) => [c.id, c]));
  for (const id of ids) {
    const c = trouves.get(id);
    if (!c) throw new PostingError(`Compte introuvable (${id}).`);
    if (!c.actif) throw new PostingError(`Le compte ${c.numero} est inactif : réactivez-le ou choisissez un autre compte.`);
  }
}

type EntryWithLines = JournalEntry & { lignes: { id: string; accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[] };

/**
 * Comptabilise une écriture dans une transaction existante.
 * Idempotent : si une écriture (non contrepassée) existe déjà pour (sourceType, sourceId),
 * elle est renvoyée telle quelle sans rien créer.
 */
export async function postEntryTx(txRecu: Prisma.TransactionClient, input: PostEntryInput): Promise<EntryWithLines> {
  const organizationId = await organisationComptable(txRecu, input.organizationId);
  const tx = dansOrg(txRecu, organizationId);
  const statut: JournalStatut = input.statut ?? "COMPTABILISE";
  const sourceType: SourceType = input.sourceType ?? "MANUEL";

  // Idempotence sur les pièces (pas sur les écritures manuelles).
  // Une écriture déjà contrepassée (reversedBy) ne compte pas : la pièce peut
  // être re-comptabilisée après correction.
  if (sourceType !== "MANUEL" && input.sourceId) {
    // L2B-21 : verrou transactionnel par pièce AVANT la recherche — deux comptabilisations simultanées de la même pièce
    // (double clic, deux onglets, job + clic) se suivent : la 2e attend la fin de la 1re puis retrouve son écriture.
    // (Un index unique partiel « non contrepassée » est impossible : le contrôle d'écart de Prisma refuserait de démarrer.)
    await txRecu.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`posting:${organizationId}:${sourceType}:${input.sourceId}`}))`;
    const existing = await tx.journalEntry.findFirst({
      where: { sourceType, sourceId: input.sourceId, reversalOfId: null, reversedBy: null },
      include: { lignes: { select: { id: true, accountId: true, debit: true, credit: true } } },
    });
    if (existing) return existing as EntryWithLines;
  }

  // Filet unique du jour comptable : toute écriture est datée à midi UTC de son jour de Québec (une pièce saisie le
  // 30 à 21 h reste du 30, pas du 1er UTC), même si l'appelant a passé un instant.
  const date = jourComptable(input.date);
  if (statut === "COMPTABILISE") await assertPeriodeOuverte(tx, date, organizationId);
  const { lignes } = validateLines(input.lignes, statut === "COMPTABILISE");
  await assertComptesActifs(tx, lignes.map((l) => l.accountId), organizationId);
  const numero = await nextJournalNumero(tx, organizationId);

  return tx.journalEntry.create({
    data: {
      organizationId,
      numero,
      date,
      description: input.description,
      sourceType,
      sourceId: input.sourceId ?? null,
      statut,
      createdById: input.createdById ?? null,
      lignes: {
        create: lignes.map((l) => ({
          organizationId,
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          description: l.description,
          projectId: l.projectId,
          taxCodeId: l.taxCodeId,
          ordre: l.ordre,
        })),
      },
    },
    include: { lignes: { select: { id: true, accountId: true, debit: true, credit: true } } },
  }) as Promise<EntryWithLines>;
}

/** Variante autonome : ouvre sa propre transaction. */
export async function postEntry(db: PrismaClient, input: PostEntryInput): Promise<EntryWithLines> {
  return db.$transaction((tx) => postEntryTx(tx, input));
}

/**
 * Contrepasse une écriture comptabilisée (correction). Crée une écriture miroir
 * (débits/crédits inversés) reliée à l'originale. Idempotent : une écriture ne peut
 * être contrepassée qu'une fois.
 */
export async function reverseEntryTx(
  txRecu: Prisma.TransactionClient,
  originalId: string,
  opts: { date?: Date; description?: string; createdById?: string | null; organizationId?: string } = {},
): Promise<EntryWithLines> {
  const organizationId = await organisationComptable(txRecu, opts.organizationId);
  const tx = dansOrg(txRecu, organizationId);
  // Écriture d'une autre organisation = introuvable.
  const original = await tx.journalEntry.findUnique({
    where: { id: originalId },
    include: { lignes: true, reversedBy: true },
  });
  if (!original) throw new PostingError("Écriture introuvable.");
  if (original.statut !== "COMPTABILISE") {
    throw new PostingError("Seule une écriture comptabilisée peut être contrepassée.");
  }
  if (original.reversalOfId) {
    throw new PostingError("Une écriture de contrepassation ne se contrepasse pas.");
  }
  if (original.reversedBy) {
    return tx.journalEntry.findUniqueOrThrow({
      where: { id: original.reversedBy.id },
      include: { lignes: { select: { id: true, accountId: true, debit: true, credit: true } } },
    }) as Promise<EntryWithLines>;
  }

  const dateContrepassation = jourComptable(opts.date ?? undefined);
  await assertPeriodeOuverte(tx, dateContrepassation, organizationId);
  const numero = await nextJournalNumero(tx, organizationId);
  return tx.journalEntry.create({
    data: {
      organizationId,
      numero,
      date: dateContrepassation,
      description: opts.description ?? `Contrepassation de ${original.numero} — ${original.description}`,
      sourceType: "CONTREPASSATION",
      sourceId: original.sourceId,
      statut: "COMPTABILISE",
      reversalOfId: original.id,
      createdById: opts.createdById ?? null,
      lignes: {
        create: original.lignes.map((l, i) => ({
          organizationId,
          accountId: l.accountId,
          debit: l.credit, // inversion
          credit: l.debit,
          description: l.description,
          projectId: l.projectId,
          taxCodeId: l.taxCodeId,
          ordre: i,
        })),
      },
    },
    include: { lignes: { select: { id: true, accountId: true, debit: true, credit: true } } },
  }) as Promise<EntryWithLines>;
}

export async function reverseEntry(
  db: PrismaClient,
  originalId: string,
  opts: { date?: Date; description?: string; createdById?: string | null; organizationId?: string } = {},
): Promise<EntryWithLines> {
  return db.$transaction((tx) => reverseEntryTx(tx, originalId, opts));
}
