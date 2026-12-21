/**
 * Scanner de factures — doublons avant d'enregistrer : dépenses, factures fournisseur et reçus de la file (non rejetés,
 * pas encore enregistrés : un reçu enregistré est déjà trouvé par sa dépense ou sa facture).
 *  - même numéro de pièce chez le même fournisseur → certain ;
 *  - même fournisseur, même total, même jour → certain ;
 *  - même fournisseur, même total à ± JOURS_DOUBLON jours → probable.
 * `db` = client de l'organisation (prismaPourOrg / prismaOrg / tx enveloppé).
 */
import type { Prisma } from "@prisma/client";
import { decalerJour, jourComptable } from "@/lib/fuseau-quebec";
import { normaliserNomFournisseur } from "./fournisseur";
import { JOURS_DOUBLON, type DoublonPossible, type LectureRecu } from "./types";

type Db = Prisma.TransactionClient;

/** Numéro de pièce comparable (PUR) : majuscules, lettres et chiffres seulement, sans zéros de tête des nombres (« F-00123 » = « f 123 »). */
export function normaliserNumeroPiece(n: string | null | undefined): string {
  return (n ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(^|[A-Z])0+(?=\d)/g, "$1");
}

const JOUR_MS = 86_400_000;
const ecartJours = (a: string, b: string) => Math.round(Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / JOUR_MS);

export interface PieceComparable {
  numeroPiece: string | null;
  /** AAAA-MM-JJ */
  date: string | null;
  total: number | null;
}

/**
 * Classement PUR d'une pièce déjà connue CHEZ LE MÊME FOURNISSEUR par rapport au reçu lu.
 * null = pas un doublon.
 */
export function classerDoublon(recu: PieceComparable, connu: PieceComparable): { certain: boolean; raison: string } | null {
  const na = normaliserNumeroPiece(recu.numeroPiece);
  if (na && na === normaliserNumeroPiece(connu.numeroPiece)) return { certain: true, raison: `même numéro de pièce (${recu.numeroPiece})` };
  if (recu.total == null || connu.total == null || Math.abs(recu.total - connu.total) >= 0.005) return null;
  if (!recu.date || !connu.date) return null;
  const ecart = ecartJours(recu.date, connu.date);
  if (ecart === 0) return { certain: true, raison: "même total le même jour" };
  if (ecart <= JOURS_DOUBLON) return { certain: false, raison: `même total à ${ecart} jour${ecart > 1 ? "s" : ""} d'écart` };
  return null;
}

/** Tri PUR : certains d'abord, puis les plus proches en date. */
export function trierDoublons(d: DoublonPossible[]): DoublonPossible[] {
  return [...d].sort((a, b) => Number(b.certain) - Number(a.certain) || (b.date ?? "").localeCompare(a.date ?? ""));
}

const jourDe = (d: Date) => jourComptable(d).toISOString().slice(0, 10);

export async function chercherDoublons(
  db: Db,
  c: { fournisseur: string | null; vendorId: string | null; date: string | null; total: number | null; numeroPiece: string | null; saufRecuScanId?: string | null },
): Promise<DoublonPossible[]> {
  const numero = (c.numeroPiece ?? "").trim() || null;
  if (c.total == null && !numero) return [];
  const recu: PieceComparable = { numeroPiece: numero, date: c.date, total: c.total };

  // Le fournisseur : celui donné, sinon les fiches dont le nom ou un alias est le même nom normalisé.
  const nomCible = c.fournisseur ? normaliserNomFournisseur(c.fournisseur) : "";
  let vendorIds: string[] = c.vendorId ? [c.vendorId] : [];
  const nomsConnus = new Set<string>(nomCible ? [nomCible] : []);
  if (vendorIds.length === 0 && nomCible) {
    const vendors = await db.vendor.findMany({ select: { id: true, nom: true, alias: true } });
    vendorIds = vendors.filter((v) => [v.nom, ...(v.alias ?? [])].some((n) => normaliserNomFournisseur(n) === nomCible)).map((v) => v.id);
  }
  if (vendorIds.length > 0) {
    const vs = await db.vendor.findMany({ where: { id: { in: vendorIds } }, select: { nom: true, alias: true } });
    for (const v of vs) for (const n of [v.nom, ...(v.alias ?? [])]) nomsConnus.add(normaliserNomFournisseur(n));
  }
  if (vendorIds.length === 0 && nomsConnus.size === 0) return [];

  // Fenêtre de dates des pièces au même total ; sans date lue, seul le numéro de pièce compte.
  const fenetre = c.date && c.total != null
    ? { gte: new Date(`${decalerJour(c.date, -JOURS_DOUBLON)}T00:00:00.000Z`), lte: new Date(`${decalerJour(c.date, JOURS_DOUBLON)}T23:59:59.999Z`) }
    : null;
  const total = c.total != null ? c.total.toFixed(2) : null;
  const out: DoublonPossible[] = [];

  if (vendorIds.length > 0) {
    const ouDepense: Prisma.ExpenseWhereInput[] = [];
    if (fenetre && total) ouDepense.push({ date: fenetre, total });
    if (numero) ouDepense.push({ numeroPiece: { equals: numero, mode: "insensitive" } });
    if (ouDepense.length > 0) {
      const depenses = await db.expense.findMany({
        where: { vendorId: { in: vendorIds }, OR: ouDepense },
        select: { id: true, numero: true, date: true, total: true, numeroPiece: true, vendor: { select: { nom: true } } },
        take: 20,
      });
      for (const d of depenses) {
        const connu = { numeroPiece: d.numeroPiece, date: jourDe(d.date), total: Number(d.total) };
        const k = classerDoublon(recu, connu);
        if (k) out.push({ type: "EXPENSE", id: d.id, numero: d.numero, date: connu.date, total: connu.total, fournisseur: d.vendor?.nom ?? null, ...k });
      }
    }

    const ouFacture: Prisma.BillWhereInput[] = [];
    if (fenetre && total) ouFacture.push({ date: fenetre, total });
    if (numero) ouFacture.push({ numeroFournisseur: { equals: numero, mode: "insensitive" } });
    if (ouFacture.length > 0) {
      const factures = await db.bill.findMany({
        where: { vendorId: { in: vendorIds }, statut: { not: "ANNULEE" }, OR: ouFacture },
        select: { id: true, numero: true, date: true, total: true, numeroFournisseur: true, vendor: { select: { nom: true } } },
        take: 20,
      });
      for (const f of factures) {
        const connu = { numeroPiece: f.numeroFournisseur, date: jourDe(f.date), total: Number(f.total) };
        const k = classerDoublon(recu, connu);
        if (k) out.push({ type: "BILL", id: f.id, numero: f.numero, date: connu.date, total: connu.total, fournisseur: f.vendor.nom, ...k });
      }
    }
  }

  // Reçus de la file pas encore enregistrés ni rejetés (lecture en JSON : comparée ici).
  const recus = await db.recuScan.findMany({
    where: {
      statut: { in: ["A_LIRE", "LU", "ERREUR"] },
      ...(c.saufRecuScanId ? { id: { not: c.saufRecuScanId } } : {}),
      creeLe: { gte: new Date(Date.now() - 400 * JOUR_MS) },
    },
    select: { id: true, lecture: true },
    orderBy: { creeLe: "desc" },
    take: 300,
  });
  for (const r of recus) {
    const l = r.lecture as unknown as LectureRecu | null;
    if (!l?.fournisseur || !nomsConnus.has(normaliserNomFournisseur(l.fournisseur))) continue;
    const k = classerDoublon(recu, { numeroPiece: l.numeroPiece ?? null, date: l.date ?? null, total: l.total ?? null });
    if (k) out.push({ type: "RECU_SCAN", id: r.id, numero: l.numeroPiece ?? null, date: l.date ?? null, total: l.total ?? null, fournisseur: l.fournisseur, ...k });
  }

  return trierDoublons(out);
}

