"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireFinance } from "@/lib/session";
import { nextSequence, reverseEntryTx } from "@/lib/accounting/posting";
import { computeTotaux, montantLigne } from "@/lib/accounting/tax";
import {
  postInvoiceTx, postBillTx, postPaymentEmisTx, postExpenseTx, encaisserFactureTx,
} from "@/lib/accounting/documents";
import { sendInvoiceToClient } from "@/lib/actions/send-invoice";
import { refusPaiement } from "@/lib/accounting/garde-paiement";
import { jourComptable } from "@/lib/fuseau-quebec";
import { comptesDePaiement, delier, refusModifDepenseLiee, relevesLiesADepense, repointerReleves } from "@/lib/banque/rapprochement";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { facturesVersementSoumission } from "@/lib/projects/versements";
import { premierIntrouvable, type ModeleOrg } from "@/lib/organisation/exiger";

interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

const D = (v: Prisma.Decimal | number | string = 0) => new Prisma.Decimal(v);
const pad = (n: number) => String(n).padStart(6, "0");

/** Organisation active et client enveloppé (étape 7, lot 3 : modèles comptables scopés). */
async function org() {
  const organizationId = await getOrgId();
  return { organizationId, db: prismaPourOrg(prisma, organizationId) };
}

/**
 * Options pour les formulaires comptables (comptes, clients, etc.).
 * Exportée d'un fichier "use server" = appelable comme action serveur par tout compte connecté :
 * le rôle finance est donc vérifié ICI (sinon un compte FIELD obtenait clients et adresses).
 */
export async function getAccountingOptions() {
  const { db } = await org();
  await requireFinance();
  const [clients, projects, vendors, accounts, taxCodes, vehicules] = await Promise.all([
    (await prismaOrg()).db.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, city: true, address: true } }),
    db.project.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.vendor.findMany({ where: { actif: true }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
    db.account.findMany({ where: { actif: true }, orderBy: { numero: "asc" }, select: { id: true, numero: true, nom: true, type: true, sousType: true } }),
    db.taxCode.findMany({ where: { actif: true }, orderBy: { code: "asc" }, select: { id: true, code: true, nom: true, tauxTps: true, tauxTvq: true } }),
    db.vehicle.findMany({ where: { actif: true, statut: { not: "VENDU" } }, orderBy: { nom: "asc" }, select: { id: true, nom: true, odometre: true } }),
  ]);
  return {
    clients,
    projects,
    vendors,
    vehicules,
    taxCodes: taxCodes.map((t) => ({ id: t.id, code: t.code, nom: t.nom, tauxTps: Number(t.tauxTps), tauxTvq: Number(t.tauxTvq) })),
    comptesProduits: accounts.filter((a) => a.type === "PRODUITS"),
    comptesCharges: accounts.filter((a) => a.type === "CHARGES" || a.type === "ACTIF"),
    // L2B-27 : comptes reliés à un compte bancaire + trésorerie + cartes (plus de numéros en dur).
    comptesBanque: await comptesDePaiement(db),
  };
}

interface LignePayload {
  description: string;
  quantite: number;
  prixUnitaire: number;
  compteId: string; // produit (facture) ou charge/actif (facture fourn.)
  taxCodeId?: string | null;
  projectId?: string | null;
}

function cleanLignes(lignes: LignePayload[]): LignePayload[] {
  return lignes
    .filter((l) => l.description?.trim() && l.compteId)
    .map((l) => ({
      description: l.description.trim(),
      quantite: Number(l.quantite) || 0,
      prixUnitaire: Number(l.prixUnitaire) || 0,
      compteId: l.compteId,
      taxCodeId: l.taxCodeId || null,
      projectId: l.projectId || null,
    }));
}

/**
 * Audit 2e organisation (E1) : chaque id reçu (client, fournisseur, projet, véhicule, compte, taxe, y compris ceux des
 * lignes) doit exister dans l'organisation courante AVANT l'écriture. Rend « X introuvable. » ou null.
 */
type Lien = readonly [ModeleOrg, string | null | undefined, string];
async function liensIntrouvables(db: PrismaClient, liens: Lien[], lignes: LignePayload[] = []): Promise<string | null> {
  const tous: Lien[] = [...liens];
  for (const l of lignes) tous.push(["account", l.compteId, "Compte"], ["taxCode", l.taxCodeId, "Code de taxe"], ["project", l.projectId, "Projet"]);
  const vus = new Set<string>();
  const uniques = tous.filter(([m, id]) => {
    if (!id) return false;
    const k = `${String(m)}:${id}`;
    if (vus.has(k)) return false;
    vus.add(k);
    return true;
  });
  return premierIntrouvable(db, uniques);
}

/** Message d'erreur adapté : lignes saisies mais sans compte, vs aucune ligne. */
function messageLignesVides(brutes: LignePayload[]): string {
  const aDuContenu = brutes.some((l) => l.description?.trim() || Number(l.prixUnitaire));
  return aDuContenu
    ? "Chaque ligne doit avoir une description ET un compte sélectionné (colonne Compte). Complétez les lignes puis réessayez."
    : "Au moins une ligne est requise.";
}

async function totauxFromLignes(tx: Prisma.TransactionClient, lignes: LignePayload[], mode: "ligne" | "total" = "ligne") {
  const taxCodes = await tx.taxCode.findMany();
  const byId = new Map(taxCodes.map((t) => [t.id, t]));
  const enrich = lignes.map((l) => {
    const tc = l.taxCodeId ? byId.get(l.taxCodeId) : null;
    return { ...l, montant: montantLigne(l.quantite, l.prixUnitaire), tauxTps: tc?.tauxTps ?? D(0), tauxTvq: tc?.tauxTvq ?? D(0) };
  });
  const totaux = computeTotaux(enrich.map((l) => ({ montant: l.montant, tauxTps: l.tauxTps, tauxTvq: l.tauxTvq })), { mode });
  return { enrich, totaux };
}

// ── FACTURES CLIENTS ─────────────────────────────────────────────────────────
interface InvoicePayload {
  clientId: string;
  projectId?: string | null;
  dateEcheance?: string | null;
  notes?: string | null;
  lignes: LignePayload[];
}

export const createInvoice = action({ nom: "comptabilite.createInvoice", roles: "finance" }, () => async (user, payload: InvoicePayload): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  if (!payload.clientId) return { ok: false, error: "Client requis." };
  const lignes = cleanLignes(payload.lignes);
  if (lignes.length === 0) return { ok: false, error: messageLignesVides(payload.lignes) };
  const introuvable = await liensIntrouvables(db, [["client", payload.clientId, "Client"], ["project", payload.projectId, "Projet"]], lignes);
  if (introuvable) return { ok: false, error: introuvable };
  try {
    const inv = await db.$transaction(async (tx) => {
      const seq = await nextSequence(tx, "invoice", organizationId);
      const { enrich, totaux } = await totauxFromLignes(tx, lignes);
      return tx.invoice.create({
        data: {
          organizationId,
          numero: `FAC-${pad(seq)}`,
          date: jourComptable(), // jour de Québec (le défaut now() de la base classerait une facture du soir au lendemain)
          clientId: payload.clientId,
          projectId: payload.projectId || null,
          dateEcheance: payload.dateEcheance ? new Date(payload.dateEcheance) : null,
          notes: payload.notes || null,
          statut: "BROUILLON",
          sousTotal: totaux.sousTotal,
          tps: totaux.tps,
          tvq: totaux.tvq,
          total: totaux.total,
          createdById: user.id,
          lignes: {
            create: enrich.map((l, i) => ({
              organizationId, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: l.montant,
              compteProduitId: l.compteId, taxCodeId: l.taxCodeId, projectId: l.projectId, ordre: i,
            })),
          },
        },
      });
    });
    revalidatePath("/comptabilite/factures");
    return { ok: true, id: inv.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/**
 * Crée une facture (brouillon) à partir d'un devis ACCEPTÉ, en reprenant les
 * OPTIONS RETENUES par le client à la signature (`signedOptions`) — sinon toutes
 * les lignes du devis. Compte de produit + taxes TPS/TVQ appliqués par défaut.
 * Idempotent : si le devis est déjà facturé, retourne la facture existante.
 */
export const creerFactureDepuisDevis = action({ nom: "comptabilite.creerFactureDepuisDevis", roles: "finance" }, () => async (user, quoteId: string): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: quoteId },
    include: { lignes: { orderBy: { ordre: "asc" } }, invoice: { select: { id: true } } },
  });
  if (!quote) return { ok: false, error: "Devis introuvable." };
  if (quote.invoice) return { ok: true, id: quote.invoice.id }; // déjà facturé → ouvrir la facture
  if (!quote.clientId) return { ok: false, error: "Ce devis n'est pas rattaché à un client — impossible de facturer." };
  if (quote.status !== "ACCEPTE") return { ok: false, error: "Seul un devis accepté peut être facturé." };
  // L2B-18 : déjà facturée par versements (acompte, mi-chantier…) → jamais une 2e facture à 100 % par-dessus.
  const versements = await facturesVersementSoumission(db, quote);
  if (versements.length > 0) {
    return { ok: false, error: `Facturez par l'échéancier des versements (onglet Argent du projet) : ${versements.map((f) => f.numero).join(", ")} déjà émise(s) pour cette soumission.` };
  }

  // Options retenues à la signature (choix du client) prioritaires ; sinon toutes les lignes.
  const signed = Array.isArray(quote.signedOptions)
    ? (quote.signedOptions as { description: string; montant: number }[])
    : null;
  const source = signed && signed.length > 0
    ? signed.map((o) => ({ description: o.description, quantite: 1, prixUnitaire: Number(o.montant) }))
    : quote.lignes.map((l) => ({ description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire) }));
  if (source.length === 0) return { ok: false, error: "Le devis n'a aucune ligne à facturer." };
  // Rabais de signature rapide accordé à la signature : déjà déduit des totaux du devis, donc aussi de la facture.
  if (quote.rabaisSigneHt != null && Number(quote.rabaisSigneHt) > 0) source.push({ description: "Rabais de signature rapide", quantite: 1, prixUnitaire: -Number(quote.rabaisSigneHt) });

  const [comptes, taxCode] = await Promise.all([
    db.account.findMany({ where: { actif: true, type: "PRODUITS" }, orderBy: { numero: "asc" }, select: { id: true, numero: true, nom: true } }),
    db.taxCode.findFirst({ where: { actif: true, tauxTps: { gt: 0 }, tauxTvq: { gt: 0 } } }),
  ]);
  const compteId = (comptes.find((c) => /vente|revenu|produit/i.test(c.nom)) ?? comptes.find((c) => c.numero.startsWith("4")) ?? comptes[0])?.id;
  if (!compteId) return { ok: false, error: "Aucun compte de produit au plan comptable." };

  const lignes: LignePayload[] = source.map((l) => ({
    description: l.description,
    quantite: l.quantite,
    prixUnitaire: l.prixUnitaire,
    compteId,
    taxCodeId: taxCode?.id ?? null,
    projectId: quote.projectId ?? null,
  }));

  try {
    const inv = await db.$transaction(async (tx) => {
      // L2A-27 : soumission signée → taxes calculées une fois sur le total, comme à la signature ; et contrôle : la
      // facture vaut au cent près le montant signé, sinon rien n'est créé (jamais une facture fausse).
      const { enrich, totaux } = await totauxFromLignes(tx, lignes, quote.signedAt ? "total" : "ligne");
      if (quote.signedAt && totaux.total.minus(D(quote.total)).abs().greaterThan(D(0.005))) {
        throw new Error(`Facture non créée : son total (${totaux.total.toFixed(2)} $) ne correspond pas au montant signé de ${quote.numero} (${D(quote.total).toFixed(2)} $). Vérifiez les lignes et le code de taxe, ou prévenez l'admin.`);
      }
      const seq = await nextSequence(tx, "invoice", organizationId);
      return tx.invoice.create({
        data: {
          organizationId,
          numero: `FAC-${pad(seq)}`,
          date: jourComptable(),
          clientId: quote.clientId!,
          projectId: quote.projectId || null,
          quoteId: quote.id,
          statut: "BROUILLON",
          sousTotal: totaux.sousTotal,
          tps: totaux.tps,
          tvq: totaux.tvq,
          total: totaux.total,
          createdById: user.id,
          lignes: {
            create: enrich.map((l, i) => ({
              organizationId, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: l.montant,
              compteProduitId: l.compteId, taxCodeId: l.taxCodeId, projectId: l.projectId, ordre: i,
            })),
          },
        },
      });
    });
    revalidatePath("/comptabilite/factures");
    revalidatePath(`/devis/${quoteId}`);
    return { ok: true, id: inv.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Modifie une facture client encore en brouillon (jamais comptabilisée). */
export const updateInvoice = action({ nom: "comptabilite.updateInvoice", roles: "finance" }, () => async (_user, id: string, payload: InvoicePayload): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  if (!payload.clientId) return { ok: false, error: "Client requis." };
  const lignes = cleanLignes(payload.lignes);
  if (lignes.length === 0) return { ok: false, error: messageLignesVides(payload.lignes) };
  const introuvable = await liensIntrouvables(db, [["client", payload.clientId, "Client"], ["project", payload.projectId, "Projet"]], lignes);
  if (introuvable) return { ok: false, error: introuvable };
  try {
    await db.$transaction(async (tx) => {
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (inv.statut !== "BROUILLON")
        throw new Error("Seul un brouillon se modifie. Pour corriger une facture comptabilisée : annulez-la (contrepassation) puis recréez-la.");
      const { enrich, totaux } = await totauxFromLignes(tx, lignes);
      await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
      await tx.invoice.update({
        where: { id },
        data: {
          clientId: payload.clientId,
          projectId: payload.projectId || null,
          dateEcheance: payload.dateEcheance ? new Date(payload.dateEcheance) : null,
          notes: payload.notes || null,
          sousTotal: totaux.sousTotal, tps: totaux.tps, tvq: totaux.tvq, total: totaux.total,
          lignes: {
            create: enrich.map((l, i) => ({
              organizationId, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: l.montant,
              compteProduitId: l.compteId, taxCodeId: l.taxCodeId, projectId: l.projectId, ordre: i,
            })),
          },
        },
      });
    });
    revalidatePath(`/comptabilite/factures/${id}`);
    revalidatePath("/comptabilite/factures");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Supprime une facture client en brouillon (aucune écriture, aucun encaissement). */
export const deleteInvoice = action({ nom: "comptabilite.deleteInvoice", roles: "finance" }, () => async (_user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id }, include: { payments: true } });
      if (inv.statut !== "BROUILLON")
        throw new Error("Seul un brouillon se supprime. Une facture comptabilisée s'annule par contrepassation.");
      if (inv.payments.length > 0) throw new Error("Des encaissements existent sur cette facture.");
      await tx.invoice.delete({ where: { id } });
    });
    revalidatePath("/comptabilite/factures");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Annule une facture comptabilisée : contrepassation de l'écriture + statut ANNULEE. */
export const cancelInvoice = action({ nom: "comptabilite.cancelInvoice", roles: "finance" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id }, include: { payments: true } });
      if (inv.statut === "BROUILLON") throw new Error("Un brouillon se supprime directement, rien à contrepasser.");
      if (inv.statut === "ANNULEE") throw new Error("Facture déjà annulée.");
      if (inv.payments.length > 0)
        throw new Error("Des encaissements sont liés à cette facture — corrigez-les d'abord (écriture de contrepassation au journal).");
      const entry = await tx.journalEntry.findFirst({
        where: { sourceType: "FACTURE_CLIENT", sourceId: id, reversalOfId: null, reversedBy: null },
      });
      if (entry) {
        await reverseEntryTx(tx, entry.id, {
          createdById: user.id,
          description: `Annulation de la facture ${inv.numero}`,
        });
      }
      await tx.invoice.update({ where: { id }, data: { statut: "ANNULEE" } });
    });
    revalidatePath(`/comptabilite/factures/${id}`);
    revalidatePath("/comptabilite/factures");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

export const sendAndPostInvoice = action({ nom: "comptabilite.sendAndPostInvoice", roles: "finance" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      // L1-09 : même garde que postInvoice — une facture ANNULÉE ou PAYÉE ne redevient jamais ENVOYÉE
      // (ni n'est comptabilisée une 2e fois). L'update conditionnel verrouille la ligne : deux clics → un seul passage.
      const r = await tx.invoice.updateMany({ where: { id, statut: "BROUILLON" }, data: { statut: "ENVOYEE" } });
      if (r.count !== 1) throw new Error("Seule une facture en brouillon s'envoie et se comptabilise (pour renvoyer une facture émise : « Renvoyer au client »).");
      await postInvoiceTx(tx, id, { createdById: user.id });
    });
    revalidatePath(`/comptabilite/factures/${id}`);
    revalidatePath("/comptabilite/factures");

    // Envoi au client (courriel + texto, lien PDF signé, aucun montant dans
    // le corps — convention Exemple). Non bloquant : la facture est comptabilisée
    // même si l'envoi échoue.
    const envoi = await sendInvoiceToClient(id);
    return { ok: true, id, error: envoi.ok ? envoi.error : `Facture comptabilisée, mais envoi impossible — ${envoi.error}` };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/**
 * Comptabilise une facture client SANS rien envoyer au client (statut ENVOYEE = émise, écriture au journal).
 * Pour une facture déjà réglée hors CRM (ex. dépôt reçu par virement) : on inscrit ensuite le paiement. 2026-12-03.
 */
export const postInvoice = action({ nom: "comptabilite.postInvoice", roles: "finance" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      // L1-09 : update conditionnel (verrou de ligne) — deux appels simultanés ne comptabilisent jamais deux fois.
      const r = await tx.invoice.updateMany({ where: { id, statut: "BROUILLON" }, data: { statut: "ENVOYEE" } });
      if (r.count !== 1) throw new Error("Seule une facture en brouillon se comptabilise.");
      await postInvoiceTx(tx, id, { createdById: user.id });
    });
    revalidatePath(`/comptabilite/factures/${id}`);
    revalidatePath("/comptabilite/factures");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

export const recordPaymentRecu = action({ nom: "comptabilite.recordPaymentRecu", roles: "finance" }, () => async (user, invoiceId: string, montant: number, compteBanqueId: string, dateStr?: string): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  try {
    // L1-09 : verrou de ligne, garde, pièce, écriture et statut PAYEE dans encaisserFactureTx (aussi utilisé, en lot
    // atomique, par l'encaissement d'un virement qui paie plusieurs factures — L2B-23).
    await db.$transaction((tx) => encaisserFactureTx(tx, { invoiceId, montant, compteBanqueId, date: dateStr, createdById: user.id, organizationId }));
    // Module 16 (R9) : ce paiement règle-t-il le dépôt d'un projet ? (au mieux)
    await (await import("@/lib/projects/depot")).rapprocherDepot(invoiceId);
    revalidatePath(`/comptabilite/factures/${invoiceId}`);
    return { ok: true, id: invoiceId };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

// ── FACTURES FOURNISSEURS ────────────────────────────────────────────────────
interface BillPayload {
  vendorId: string;
  projectId?: string | null;
  numeroFournisseur?: string | null;
  dateEcheance?: string | null;
  lignes: LignePayload[];
}

export const createBill = action({ nom: "comptabilite.createBill", roles: "finance" }, () => async (user, payload: BillPayload): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  if (!payload.vendorId) return { ok: false, error: "Fournisseur requis." };
  const lignes = cleanLignes(payload.lignes);
  if (lignes.length === 0) return { ok: false, error: messageLignesVides(payload.lignes) };
  const introuvable = await liensIntrouvables(db, [["vendor", payload.vendorId, "Fournisseur"], ["project", payload.projectId, "Projet"]], lignes);
  if (introuvable) return { ok: false, error: introuvable };
  try {
    const bill = await db.$transaction(async (tx) => {
      const seq = await nextSequence(tx, "bill", organizationId);
      const { enrich, totaux } = await totauxFromLignes(tx, lignes);
      return tx.bill.create({
        data: {
          organizationId,
          numero: `FF-${pad(seq)}`,
          date: jourComptable(),
          numeroFournisseur: payload.numeroFournisseur || null,
          vendorId: payload.vendorId,
          projectId: payload.projectId || null,
          dateEcheance: payload.dateEcheance ? new Date(payload.dateEcheance) : null,
          statut: "BROUILLON",
          sousTotal: totaux.sousTotal, tps: totaux.tps, tvq: totaux.tvq, total: totaux.total,
          createdById: user.id,
          lignes: {
            create: enrich.map((l, i) => ({
              organizationId, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: l.montant,
              compteId: l.compteId, taxCodeId: l.taxCodeId, projectId: l.projectId, ordre: i,
            })),
          },
        },
      });
    });
    revalidatePath("/comptabilite/fournisseurs");
    return { ok: true, id: bill.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Modifie une facture fournisseur encore en brouillon (jamais comptabilisée). */
export const updateBill = action({ nom: "comptabilite.updateBill", roles: "finance" }, () => async (_user, id: string, payload: BillPayload): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  if (!payload.vendorId) return { ok: false, error: "Fournisseur requis." };
  const lignes = cleanLignes(payload.lignes);
  if (lignes.length === 0) return { ok: false, error: messageLignesVides(payload.lignes) };
  const introuvable = await liensIntrouvables(db, [["vendor", payload.vendorId, "Fournisseur"], ["project", payload.projectId, "Projet"]], lignes);
  if (introuvable) return { ok: false, error: introuvable };
  try {
    await db.$transaction(async (tx) => {
      const bill = await tx.bill.findUniqueOrThrow({ where: { id } });
      if (bill.statut !== "BROUILLON")
        throw new Error("Seul un brouillon se modifie. Pour corriger une facture comptabilisée : annulez-la (contrepassation) puis recréez-la.");
      const { enrich, totaux } = await totauxFromLignes(tx, lignes);
      await tx.billLine.deleteMany({ where: { billId: id } });
      await tx.bill.update({
        where: { id },
        data: {
          vendorId: payload.vendorId,
          projectId: payload.projectId || null,
          numeroFournisseur: payload.numeroFournisseur || null,
          dateEcheance: payload.dateEcheance ? new Date(payload.dateEcheance) : null,
          sousTotal: totaux.sousTotal, tps: totaux.tps, tvq: totaux.tvq, total: totaux.total,
          lignes: {
            create: enrich.map((l, i) => ({
              organizationId, description: l.description, quantite: D(l.quantite), prixUnitaire: D(l.prixUnitaire), montant: l.montant,
              compteId: l.compteId, taxCodeId: l.taxCodeId, projectId: l.projectId, ordre: i,
            })),
          },
        },
      });
    });
    revalidatePath(`/comptabilite/fournisseurs/${id}`);
    revalidatePath("/comptabilite/fournisseurs");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

export const postBillAction = action({ nom: "comptabilite.postBillAction", roles: "finance" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      // L1-09 : seul un BROUILLON se comptabilise (une facture annulée ou payée ne revient jamais « à payer »).
      const r = await tx.bill.updateMany({ where: { id, statut: "BROUILLON" }, data: { statut: "A_PAYER" } });
      if (r.count !== 1) throw new Error("Seule une facture fournisseur en brouillon se comptabilise.");
      await postBillTx(tx, id, { createdById: user.id });
    });
    revalidatePath(`/comptabilite/fournisseurs/${id}`);
    revalidatePath("/comptabilite/fournisseurs");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

export const recordPaymentEmis = action({ nom: "comptabilite.recordPaymentEmis", roles: "finance" }, () => async (user, billId: string, montant: number, compteBanqueId: string, dateStr?: string): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  try {
    await db.$transaction(async (tx) => {
      // L1-09 : verrou de ligne EN PREMIER, puis la garde (statut, signe, reste dû).
      await tx.bill.update({ where: { id: billId }, data: { updatedAt: new Date() } });
      const avant = await tx.bill.findUniqueOrThrow({ where: { id: billId }, include: { payments: true } });
      const refus = refusPaiement({
        statut: avant.statut,
        total: Number(avant.total),
        dejaPaye: Number(avant.payments.reduce((s, x) => s.plus(D(x.montant)), D(0))),
        montant: Number(montant),
      });
      if (refus) throw new Error(refus);
      const seq = await nextSequence(tx, "payment", organizationId);
      const p = await tx.payment.create({
        data: { organizationId, numero: `PAY-${pad(seq)}`, sens: "EMIS", montant: D(montant), compteBanqueId, billId, date: jourComptable(dateStr), createdById: user.id },
      });
      await postPaymentEmisTx(tx, p.id, { createdById: user.id });
      const bill = await tx.bill.findUniqueOrThrow({ where: { id: billId }, include: { payments: true } });
      const paye = bill.payments.reduce((s, x) => s.plus(D(x.montant)), D(0));
      // Valeurs absolues : une note de crédit fournisseur (total négatif) se règle en négatif.
      if (paye.abs().greaterThanOrEqualTo(D(bill.total).abs())) await tx.bill.update({ where: { id: billId }, data: { statut: "PAYEE" } });
    });
    revalidatePath(`/comptabilite/fournisseurs/${billId}`);
    return { ok: true, id: billId };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Supprime une facture fournisseur en brouillon (aucune écriture, aucun paiement). */
export const deleteBill = action({ nom: "comptabilite.deleteBill", roles: "finance" }, () => async (_user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      const bill = await tx.bill.findUniqueOrThrow({ where: { id }, include: { payments: true } });
      if (bill.statut !== "BROUILLON")
        throw new Error("Seul un brouillon se supprime. Une facture comptabilisée s'annule par contrepassation.");
      if (bill.payments.length > 0) throw new Error("Des paiements existent sur cette facture.");
      await tx.bill.delete({ where: { id } });
    });
    revalidatePath("/comptabilite/fournisseurs");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Annule une facture fournisseur comptabilisée : contrepassation + statut ANNULEE. */
export const cancelBill = action({ nom: "comptabilite.cancelBill", roles: "finance" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      const bill = await tx.bill.findUniqueOrThrow({ where: { id }, include: { payments: true } });
      if (bill.statut === "BROUILLON") throw new Error("Un brouillon se supprime directement, rien à contrepasser.");
      if (bill.statut === "ANNULEE") throw new Error("Facture déjà annulée.");
      if (bill.payments.length > 0)
        throw new Error("Des paiements sont liés à cette facture — corrigez-les d'abord (écriture de contrepassation au journal).");
      const entry = await tx.journalEntry.findFirst({
        where: { sourceType: "FACTURE_FOURNISSEUR", sourceId: id, reversalOfId: null, reversedBy: null },
      });
      if (entry) {
        await reverseEntryTx(tx, entry.id, {
          createdById: user.id,
          description: `Annulation de la facture fournisseur ${bill.numero}`,
        });
      }
      await tx.bill.update({ where: { id }, data: { statut: "ANNULEE" } });
    });
    revalidatePath(`/comptabilite/fournisseurs/${id}`);
    revalidatePath("/comptabilite/fournisseurs");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

export const createVendor = action({ nom: "comptabilite.createVendor", roles: "finance" }, () => async (_user, nom: string): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  if (!nom?.trim()) return { ok: false, error: "Nom requis." };
  const v = await db.vendor.create({ data: { organizationId: orgId, nom: nom.trim() } });
  revalidatePath("/comptabilite/fournisseurs");
  return { ok: true, id: v.id };
});

// ── DÉPENSES DIRECTES ────────────────────────────────────────────────────────
interface ExpensePayload {
  date?: string | null;
  compteId: string;
  montant: number;
  taxCodeId?: string | null;
  projectId?: string | null;
  vehicleId?: string | null;
  odometre?: number | null;
  litres?: number | null;
  compteBanqueId: string;
  vendorId?: string | null;
  note?: string | null;
}

export const createExpense = action({ nom: "comptabilite.createExpense", roles: "finance" }, () => async (user, payload: ExpensePayload): Promise<ActionResult> => {
  const { db, organizationId } = await org();
  if (!payload.compteId || !payload.compteBanqueId) return { ok: false, error: "Compte de charge et compte de paiement requis." };
  if (!payload.montant || payload.montant <= 0) return { ok: false, error: "Montant invalide." };
  // Comptes : vérifiés à la comptabilisation (assertComptesActifs) ; les autres liens, ici, avant l'écriture.
  const introuvable = await liensIntrouvables(db, [
    ["project", payload.projectId, "Projet"], ["vehicle", payload.vehicleId, "Véhicule"], ["vendor", payload.vendorId, "Fournisseur"], ["taxCode", payload.taxCodeId, "Code de taxe"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };
  try {
    const orgId = organizationId;
    const exp = await db.$transaction(async (tx) => {
      const seq = await nextSequence(tx, "expense", organizationId);
      const taxCode = payload.taxCodeId ? await tx.taxCode.findUnique({ where: { id: payload.taxCodeId } }) : null;
      const m = D(payload.montant);
      const tps = taxCode ? m.times(taxCode.tauxTps).toDecimalPlaces(2) : D(0);
      const tvq = taxCode ? m.times(taxCode.tauxTvq).toDecimalPlaces(2) : D(0);
      const created = await tx.expense.create({
        data: {
          organizationId,
          numero: `DEP-${pad(seq)}`,
          date: jourComptable(payload.date),
          compteId: payload.compteId,
          montant: m, tps, tvq, total: m.plus(tps).plus(tvq),
          taxCodeId: payload.taxCodeId || null,
          projectId: payload.projectId || null,
          vehicleId: payload.vehicleId || null,
          odometre: payload.odometre ?? null,
          litres: payload.litres != null ? D(payload.litres) : null,
          compteBanqueId: payload.compteBanqueId,
          vendorId: payload.vendorId || null,
          note: payload.note || null,
          createdById: user.id,
        },
      });
      await postExpenseTx(tx, created.id, { createdById: user.id });
      // Un relevé d'odomètre plus récent met à jour le véhicule.
      if (payload.vehicleId && payload.odometre != null) {
        const veh = await tx.vehicle.findUnique({ where: { id: payload.vehicleId, organizationId: orgId }, select: { odometre: true } });
        if (veh && (veh.odometre == null || payload.odometre > veh.odometre)) {
          await tx.vehicle.update({ where: { id: payload.vehicleId, organizationId: orgId }, data: { odometre: payload.odometre } });
        }
      }
      return created;
    });
    revalidatePath("/comptabilite/depenses");
    revalidatePath("/comptabilite/vehicules");
    return { ok: true, id: exp.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

export interface UpdateExpensePayload {
  date: string; // YYYY-MM-DD
  vendorId?: string | null;
  compteId: string;
  /** Montants exacts (HT / TPS / TVQ), comme sur le reçu scanné. */
  montant: number;
  tps: number;
  tvq: number;
  compteBanqueId: string;
  projectId?: string | null;
  note?: string | null;
}

/**
 * Transactions du relevé bancaire reliées à cette dépense. Plan 20 (banque privée) : une dépense rapprochée d'un relevé ne se
 * modifie ni ne se supprime que par quelqu'un qui a accès à la banque — sinon refus, rien n'est touché.
 */
const REFUS_DEPENSE_RAPPROCHEE = "Cette dépense est rapprochée d'une transaction bancaire : seule une personne qui a accès à la banque peut la modifier ou la supprimer.";
async function relevesLies(tx: Prisma.TransactionClient, expenseId: string) {
  const liees = await relevesLiesADepense(tx, expenseId);
  if (liees.length && !(await accesBanqueCourant())) throw new Error(REFUS_DEPENSE_RAPPROCHEE);
  return liees;
}

/**
 * Corrige une dépense déjà comptabilisée : contrepassation de l'ancienne
 * écriture puis re-comptabilisation avec les valeurs corrigées (l'écriture
 * originale reste intacte au journal — conforme partie double).
 */
export const updateExpense = action({ nom: "comptabilite.updateExpense", roles: "finance" }, () => async (user, id: string, p: UpdateExpensePayload): Promise<ActionResult> => {
  const { db } = await org();
  if (!p.compteId || !p.compteBanqueId) return { ok: false, error: "Compte de charge et compte de paiement requis." };
  // Négatif permis = remboursement (note de crédit) ; seul zéro est invalide.
  if (!Number.isFinite(p.montant) || p.montant === 0) return { ok: false, error: "Montant invalide." };
  if (!Number.isFinite(p.tps) || !Number.isFinite(p.tvq)) return { ok: false, error: "Taxes invalides." };
  const date = p.date ? jourComptable(p.date) : new Date(NaN);
  if (Number.isNaN(date.getTime())) return { ok: false, error: "Date invalide." };
  const introuvable = await liensIntrouvables(db, [["project", p.projectId, "Projet"], ["vendor", p.vendorId, "Fournisseur"]]);
  if (introuvable) return { ok: false, error: introuvable };
  try {
    await db.$transaction(async (tx) => {
      const exp = await tx.expense.findUniqueOrThrow({ where: { id } });
      // L2B-16 : une dépense rapprochée d'un relevé garde le montant du relevé (sinon le lien ment).
      const liees = await relevesLies(tx, id);
      const refus = refusModifDepenseLiee(liees, D(p.montant).plus(D(p.tps)).plus(D(p.tvq)));
      if (refus) throw new Error(refus);
      const entry = await tx.journalEntry.findFirst({
        where: { sourceType: "DEPENSE", sourceId: id, reversalOfId: null, reversedBy: null, statut: "COMPTABILISE" },
      });
      if (entry) {
        await reverseEntryTx(tx, entry.id, {
          createdById: user.id,
          description: `Correction de la dépense ${exp.numero}`,
        });
      }
      await tx.expense.update({
        where: { id },
        data: {
          date,
          vendorId: p.vendorId || null,
          compteId: p.compteId,
          montant: D(p.montant),
          tps: D(p.tps),
          tvq: D(p.tvq),
          total: D(p.montant).plus(D(p.tps)).plus(D(p.tvq)),
          taxCodeId: null, // taxes exactes saisies → pas de recalcul par code
          compteBanqueId: p.compteBanqueId,
          projectId: p.projectId || null,
          note: p.note || null,
        },
      });
      const nouvelle = await postExpenseTx(tx, id, { createdById: user.id });
      // Le relevé relié pointe vers la NOUVELLE écriture (l'ancienne est contrepassée).
      await repointerReleves(tx, liees.map((t) => t.id), nouvelle.id);
    });
    revalidatePath(`/comptabilite/depenses/${id}`);
    revalidatePath("/comptabilite/depenses");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/**
 * Supprime une dépense : son écriture comptabilisée est d'abord contrepassée
 * (le grand livre reste équilibré et traçable), puis la pièce est retirée.
 */
export const deleteExpense = action({ nom: "comptabilite.deleteExpense", roles: "finance" }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await org();
  try {
    await db.$transaction(async (tx) => {
      const exp = await tx.expense.findUniqueOrThrow({ where: { id } });
      const entry = await tx.journalEntry.findFirst({
        where: { sourceType: "DEPENSE", sourceId: id, reversalOfId: null, reversedBy: null },
      });
      if (entry) {
        await reverseEntryTx(tx, entry.id, {
          createdById: user.id,
          description: `Annulation de la dépense ${exp.numero}`,
        });
      }
      // L2B-16 : la transaction du relevé qui représentait cette dépense redevient « À classer » (jamais orpheline).
      for (const t of await relevesLies(tx, id)) await delier(tx, t.id);
      await tx.expense.delete({ where: { id } });
    });
    revalidatePath("/comptabilite/depenses");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});
