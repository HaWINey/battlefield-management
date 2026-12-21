/**
 * Bons de commande de bout en bout (lot 6, fiche L6-03, vague 17) : lecture, création (liste d'achat ou à la main),
 * modification du brouillon, émission (= approbation : le montant devient un coût ENGAGÉ), réception partielle ou complète,
 * annulation, liaison avec la facture fournisseur (l'engagé devient du réel sans double compte). Règles pures :
 * bons-regles.ts. Par `prismaOrg()` seulement.
 *
 * AUCUN envoi au fournisseur (le bon se télécharge / s'imprime : /projets/[id]/bons/[bonId]) et AUCUNE donnée du client
 * final sur le bon (ni nom, ni téléphone, ni adresse — décision D-L6-D en attente).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/session";
import type { CleMontant } from "@/lib/prevu-reel";
import {
  STATUTS_ENGAGES, TYPES_BON, avertissementEcart, borneRecue, engageParPoste, engageRestant, montantFacture, nettoyerLignes, numeroBc,
  peutAnnuler, peutEmettre, peutLierFacture, peutModifier, peutRecevoir, plusGrandNumeroBc, statutApresReception, type TypeBon,
} from "./bons-regles";

type Tx = Prisma.TransactionClient | PrismaClient;
type Resultat = { ok: true; id: string; numero?: string; avertissement?: string | null } | { ok: false; error: string };

const D = (n: number) => new Prisma.Decimal(n);
const r2 = (v: number) => Math.round(v * 100) / 100;
const versType = (v: unknown): TypeBon => (TYPES_BON.includes(v as TypeBon) ? (v as TypeBon) : "MATERIAUX");

/** Clé du verrou des numéros de bons de commande (constante arbitraire, distincte de celle des devis). */
const VERROU_NUMERO_BC = 724_310_017;

/**
 * Réserve `n` numéros BC- consécutifs : plus grand BC- de l'organisation + 1, sous verrou transactionnel (deux créations
 * simultanées passent l'une après l'autre) ; unicité (organizationId, numero) en base. À appeler DANS une transaction.
 */
export async function reserverNumerosBc(tx: Prisma.TransactionClient, orgId: string, n: number): Promise<string[]> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VERROU_NUMERO_BC}::int, hashtext(${orgId}))`;
  const existants = await tx.purchaseOrder.findMany({ where: { organizationId: orgId, numero: { startsWith: "BC-" } }, select: { numero: true } });
  let seq = plusGrandNumeroBc(existants.map((p) => p.numero));
  return Array.from({ length: n }, () => numeroBc(++seq));
}

const SELECT_BON = {
  id: true, projectId: true, numero: true, fournisseur: true, vendorId: true, type: true, status: true, montant: true, note: true,
  emisLe: true, recuLe: true, createdAt: true,
  lignes: { select: { id: true, description: true, quantite: true, prixUnitaire: true, montant: true, quantiteRecue: true, shoppingItemId: true }, orderBy: { id: "asc" as const } },
  bills: { select: { id: true, numero: true, statut: true, sousTotal: true, date: true } },
} satisfies Prisma.PurchaseOrderSelect;

type BonBrut = Prisma.PurchaseOrderGetPayload<{ select: typeof SELECT_BON }>;

function versVue(b: BonBrut) {
  const montant = Number(b.montant);
  const factures = b.bills.map((f) => ({ id: f.id, numero: f.numero, statut: f.statut as string, sousTotal: Number(f.sousTotal), date: f.date.toISOString().slice(0, 10) }));
  const facture = montantFacture(factures);
  return {
    id: b.id, projectId: b.projectId, numero: b.numero, fournisseur: b.fournisseur, vendorId: b.vendorId, type: b.type as TypeBon, statut: b.status as string,
    montant, note: b.note, emisLe: b.emisLe?.toISOString() ?? null, recuLe: b.recuLe?.toISOString() ?? null, creeLe: b.createdAt.toISOString(),
    lignes: b.lignes.map((l) => ({ id: l.id, description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), montant: Number(l.montant), quantiteRecue: Number(l.quantiteRecue), shoppingItemId: l.shoppingItemId })),
    factures, facture, engage: engageRestant({ status: b.status, montant, factures }), avertissement: factures.length ? avertissementEcart(montant, facture) : null,
  };
}
export type BonVue = ReturnType<typeof versVue>;

/** Bons d'un projet (récents d'abord). */
export async function lireBonsProjet(projectId: string): Promise<BonVue[]> {
  const { db } = await prismaOrg();
  const bons = await db.purchaseOrder.findMany({ where: { projectId }, select: SELECT_BON, orderBy: { createdAt: "desc" }, take: 200 });
  return bons.map(versVue);
}

/** Bons ouverts de l'organisation (émis, pas entièrement facturés) — ou d'un projet. */
export async function lireBonsOuverts(f: { projectId?: string; vendorId?: string } = {}) {
  const { db } = await prismaOrg();
  const bons = await db.purchaseOrder.findMany({
    where: { status: { in: [...STATUTS_ENGAGES] }, ...(f.projectId ? { projectId: f.projectId } : {}), ...(f.vendorId ? { vendorId: f.vendorId } : {}) },
    select: { ...SELECT_BON, project: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 500,
  });
  return bons.map((b) => ({ ...versVue(b), projet: b.project.name })).filter((b) => b.engage > 0 || b.statut !== "RECU");
}

export async function lireBon(id: string): Promise<BonVue | null> {
  const { db } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id }, select: SELECT_BON });
  return b ? versVue(b) : null;
}

/** Engagé non facturé par poste du coût projeté (bons émis du projet ; lib/projects/projection.ts). */
export async function engageParPosteProjet(projectId: string): Promise<Partial<Record<CleMontant, number>>> {
  const { db } = await prismaOrg();
  const bons = await db.purchaseOrder.findMany({
    where: { projectId, status: { in: [...STATUTS_ENGAGES] } },
    select: { status: true, type: true, montant: true, bills: { select: { statut: true, sousTotal: true } } },
  });
  return engageParPoste(bons.map((b) => ({ status: b.status, type: b.type, montant: Number(b.montant), factures: b.bills.map((f) => ({ statut: f.statut, sousTotal: Number(f.sousTotal) })) })));
}

async function auditer(user: SessionUser, projectId: string, summary: string) {
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary });
}

/** Nom du fournisseur : celui du catalogue (vendorId) sinon le texte saisi, sinon « Fournisseur à préciser ». */
async function nomFournisseur(db: Tx, vendorId: string | null, saisi: string | null): Promise<{ vendorId: string | null; nom: string } | null> {
  if (vendorId) {
    const v = await db.vendor.findUnique({ where: { id: vendorId }, select: { id: true, nom: true } });
    if (!v) return null;
    return { vendorId: v.id, nom: v.nom };
  }
  return { vendorId: null, nom: saisi?.trim().slice(0, 200) || "Fournisseur à préciser" };
}

export interface ChampsBon { fournisseur?: string | null; vendorId?: string | null; type?: string; note?: string | null; lignes?: unknown }

/** Bon BROUILLON saisi à la main (lignes libres). */
export async function creerBon(user: SessionUser, projectId: string, c: ChampsBon): Promise<Resultat> {
  const { db, orgId } = await prismaOrg();
  const lignes = nettoyerLignes(c.lignes);
  if (!lignes.length) return { ok: false, error: "Au moins une ligne (description et quantité plus grande que 0)." };
  const f = await nomFournisseur(db, c.vendorId ?? null, c.fournisseur ?? null);
  if (!f) return { ok: false, error: "Fournisseur introuvable." };
  const cree = await db.$transaction(async (tx) => {
    const [numero] = await reserverNumerosBc(tx, orgId, 1);
    return tx.purchaseOrder.create({
      data: {
        organizationId: orgId, projectId, numero, fournisseur: f.nom, vendorId: f.vendorId, type: versType(c.type), note: c.note?.trim().slice(0, 1000) || null,
        status: "BROUILLON", montant: D(r2(lignes.reduce((s, l) => s + l.montant, 0))),
        lignes: { create: lignes.map((l) => ({ organizationId: orgId, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: D(l.montant) })) },
      },
      select: { id: true, numero: true },
    });
  }, { maxWait: 10_000, timeout: 20_000 });
  await auditer(user, projectId, `Bon de commande créé : ${cree.numero} (${f.nom})`);
  return { ok: true, id: cree.id, numero: cree.numero };
}

/** Modifie un bon BROUILLON (fournisseur, type, note ; lignes remplacées si fournies). */
export async function modifierBon(user: SessionUser, id: string, c: ChampsBon): Promise<Resultat> {
  const { db, orgId } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id }, select: { id: true, projectId: true, numero: true, status: true, vendorId: true, fournisseur: true } });
  if (!b) return { ok: false, error: "Bon de commande introuvable." };
  if (!peutModifier(b.status)) return { ok: false, error: "Seul un bon en brouillon se modifie." };
  const data: Prisma.PurchaseOrderUpdateInput = {};
  if (c.vendorId !== undefined || c.fournisseur !== undefined) {
    const f = await nomFournisseur(db, c.vendorId === undefined ? b.vendorId : c.vendorId, c.fournisseur === undefined ? b.fournisseur : c.fournisseur);
    if (!f) return { ok: false, error: "Fournisseur introuvable." };
    data.fournisseur = f.nom;
    data.vendorId = f.vendorId;
  }
  if (c.type !== undefined) data.type = versType(c.type);
  if (c.note !== undefined) data.note = c.note?.trim().slice(0, 1000) || null;
  const lignes = c.lignes !== undefined ? nettoyerLignes(c.lignes) : null;
  if (lignes && !lignes.length) return { ok: false, error: "Au moins une ligne (description et quantité plus grande que 0)." };
  await db.$transaction(async (tx) => {
    if (lignes) {
      await tx.pOLineItem.deleteMany({ where: { purchaseOrderId: id } });
      await tx.pOLineItem.createMany({ data: lignes.map((l) => ({ organizationId: orgId, purchaseOrderId: id, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: D(l.montant) })) });
      data.montant = D(r2(lignes.reduce((s, l) => s + l.montant, 0)));
    }
    await tx.purchaseOrder.update({ where: { id }, data });
  });
  await auditer(user, b.projectId, `Bon de commande ${b.numero} modifié`);
  return { ok: true, id };
}

/** Émet (approuve) un bon BROUILLON : il devient un coût engagé ; ses articles de la liste d'achat passent « commandé ». */
export async function emettreBon(user: SessionUser, id: string): Promise<Resultat> {
  const { db } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id }, select: { id: true, projectId: true, numero: true, status: true, montant: true, _count: { select: { lignes: true } } } });
  if (!b) return { ok: false, error: "Bon de commande introuvable." };
  if (!peutEmettre(b.status)) return { ok: false, error: "Ce bon est déjà émis ou annulé." };
  if (!b._count.lignes) return { ok: false, error: "Bon sans ligne : rien à émettre." };
  const maintenant = new Date();
  await db.$transaction([
    db.purchaseOrder.update({ where: { id }, data: { status: "ENVOYE", emisLe: maintenant, emisParId: user.id } }),
    db.shoppingItem.updateMany({ where: { purchaseOrderId: id, statut: "A_ACHETER" }, data: { statut: "COMMANDE", commandeLe: maintenant, achetePar: user.id } }),
  ]);
  await auditer(user, b.projectId, `Bon de commande ${b.numero} émis (coût engagé : ${Number(b.montant).toFixed(2)} $)`);
  return { ok: true, id, numero: b.numero };
}

/**
 * Réception : `recu` = quantités reçues PAR LIGNE (cumul, borné à la quantité commandée) ; « tout » = tout reçu.
 * Statut : RECU si tout est reçu, RECU_PARTIEL sinon. Les articles de la liste d'achat des lignes complètes passent « reçu ».
 */
export async function recevoirBon(user: SessionUser, id: string, recu: "tout" | { ligneId: string; quantiteRecue: number }[]): Promise<Resultat> {
  const { db } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id }, select: { id: true, projectId: true, numero: true, status: true, lignes: { select: { id: true, quantite: true, quantiteRecue: true, shoppingItemId: true } } } });
  if (!b) return { ok: false, error: "Bon de commande introuvable." };
  if (!peutRecevoir(b.status)) return { ok: false, error: b.status === "BROUILLON" ? "Émettez d'abord le bon." : "Ce bon est déjà reçu ou annulé." };
  const saisies = recu === "tout" ? null : new Map(recu.map((r) => [r.ligneId, Number(r.quantiteRecue)]));
  if (saisies && ![...saisies.keys()].some((k) => b.lignes.some((l) => l.id === k))) return { ok: false, error: "Aucune ligne de ce bon dans la réception." };
  const lignes = b.lignes.map((l) => {
    const quantite = Number(l.quantite);
    const quantiteRecue = saisies ? (saisies.has(l.id) ? borneRecue(saisies.get(l.id)!, quantite) : Number(l.quantiteRecue)) : quantite;
    return { id: l.id, quantite, quantiteRecue, shoppingItemId: l.shoppingItemId };
  });
  const statut = statutApresReception(lignes) ?? "ENVOYE";
  const maintenant = new Date();
  const completes = lignes.filter((l) => l.quantiteRecue >= l.quantite - 1e-9 && l.shoppingItemId).map((l) => l.shoppingItemId!);
  await db.$transaction([
    ...lignes.map((l) => db.pOLineItem.update({ where: { id: l.id }, data: { quantiteRecue: D(l.quantiteRecue) } })),
    db.purchaseOrder.update({ where: { id }, data: { status: statut, recuLe: statut === "RECU" ? maintenant : null } }),
    // Articles reçus : ceux des lignes complètes ; bon entièrement reçu : tous ses articles (anciens bons sans lien par ligne).
    ...(statut === "RECU" || completes.length
      ? [db.shoppingItem.updateMany({
          where: { statut: { in: ["A_ACHETER", "COMMANDE"] }, ...(statut === "RECU" ? { purchaseOrderId: id } : { id: { in: completes } }) },
          data: { statut: "RECU", recuLe: maintenant },
        })]
      : []),
  ]);
  await auditer(user, b.projectId, `Bon de commande ${b.numero} : réception (${statut === "RECU" ? "complet" : statut === "RECU_PARTIEL" ? "partiel" : "rien de reçu"})`);
  return { ok: true, id };
}

/** Annule un bon (jamais supprimé) : brouillon, ou émis sans réception ni facture. Ses articles redeviennent « à acheter ». */
export async function annulerBon(user: SessionUser, id: string): Promise<Resultat> {
  const { db } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id }, select: { id: true, projectId: true, numero: true, status: true, lignes: { select: { quantiteRecue: true } }, _count: { select: { bills: true } } } });
  if (!b) return { ok: false, error: "Bon de commande introuvable." };
  if (!peutAnnuler(b.status, { recu: b.lignes.some((l) => Number(l.quantiteRecue) > 0), factures: b._count.bills })) {
    return { ok: false, error: "Ce bon ne s'annule plus (déjà annulé, reçu en tout ou en partie, ou lié à une facture)." };
  }
  await db.$transaction([
    db.purchaseOrder.update({ where: { id }, data: { status: "ANNULE" } }),
    db.shoppingItem.updateMany({ where: { purchaseOrderId: id, statut: "COMMANDE" }, data: { statut: "A_ACHETER", commandeLe: null, achetePar: null } }),
    db.shoppingItem.updateMany({ where: { purchaseOrderId: id }, data: { purchaseOrderId: null } }),
  ]);
  await auditer(user, b.projectId, `Bon de commande ${b.numero} annulé`);
  return { ok: true, id };
}

/**
 * Lie (ou délie, billId null) une facture fournisseur au bon : la facture compte déjà dans le réel du projet, l'engagé du
 * bon baisse d'autant. La facture doit être imputée au même projet. Écart de plus de 2 % → avertissement (pas de refus).
 */
export async function lierFactureBon(user: SessionUser, id: string, billId: string, delier = false): Promise<Resultat> {
  const { db } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id }, select: { id: true, projectId: true, numero: true, status: true, montant: true } });
  if (!b) return { ok: false, error: "Bon de commande introuvable." };
  const f = await db.bill.findUnique({ where: { id: billId }, select: { id: true, numero: true, projectId: true, purchaseOrderId: true } });
  if (!f) return { ok: false, error: "Facture fournisseur introuvable." };
  if (delier) {
    if (f.purchaseOrderId !== id) return { ok: false, error: "Cette facture n'est pas liée à ce bon." };
    await db.bill.update({ where: { id: billId }, data: { purchaseOrderId: null } });
    await auditer(user, b.projectId, `Facture ${f.numero} déliée du bon ${b.numero}`);
    return { ok: true, id };
  }
  if (!peutLierFacture(b.status)) return { ok: false, error: "Émettez d'abord le bon (un brouillon ou un bon annulé ne se lie pas)." };
  if (f.projectId !== b.projectId) return { ok: false, error: "Imputez d'abord la facture au projet du bon." };
  if (f.purchaseOrderId && f.purchaseOrderId !== id) return { ok: false, error: "Cette facture est déjà liée à un autre bon." };
  await db.bill.update({ where: { id: billId }, data: { purchaseOrderId: id } });
  const liees = await db.bill.findMany({ where: { purchaseOrderId: id }, select: { statut: true, sousTotal: true } });
  const avertissement = avertissementEcart(Number(b.montant), montantFacture(liees.map((x) => ({ statut: x.statut, sousTotal: Number(x.sousTotal) }))));
  await auditer(user, b.projectId, `Facture ${f.numero} liée au bon ${b.numero}${avertissement ? " (écart de plus de 2 %)" : ""}`);
  return { ok: true, id, avertissement };
}
