/**
 * Scanner de factures — ENREGISTREMENT d'un reçu validé par le bureau (contrat : lib/scan/types.ts, ValidationRecu).
 *
 *  - mode PAYEE, une seule catégorie → dépense (Expense DEP-) + `postExpenseTx`, avec heure d'achat, numéro de pièce,
 *    lecture complète (`scanDonnees`) et litres ; transaction du relevé reliée (EXPENSE) si demandée ;
 *  - mode A_PAYER, ou répartition (≥ 2 parts) → facture fournisseur (Bill FF-) + une BillLine par part + `postBillTx` ;
 *    en mode PAYEE la facture est payée tout de suite (Payment PAY- + `postPaymentEmisTx`, relevé relié en PAYMENT).
 *
 * Aucune nouvelle logique d'écriture : uniquement les fonctions de lib/accounting/documents.ts et les séquences
 * `nextSequence`, dans UNE transaction par reçu. Dates comptables à midi UTC du jour (`jourComptable`).
 *
 * Taxes d'une facture : `postBillTx` RECALCULE la TPS / TVQ de chaque ligne depuis son code de taxe (montant × taux,
 * arrondi par ligne) : un prorata ne retombe donc pas toujours au cent sur les taxes imprimées. Les taxes EXACTES du reçu
 * sont portées par deux lignes sans code de taxe sur les comptes CTI 1300 (TPS) et RTI 1310 (TVQ) : l'écriture est
 * Dr charges (par part et projet) / Dr 1300 / Dr 1310 / Cr 2000, équilibrée, au total du reçu, comme `postExpenseTx`
 * le fait pour une dépense (taxes exactes stockées).
 *
 * Banque privée (plan 20) : la transaction du relevé n'est lue ou reliée que si l'appelant a passé `accesBanque` =
 * `accesBanqueCourant()` de l'utilisateur ; sinon refus, rien n'est lu.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { nextSequence, PostingError } from "@/lib/accounting/posting";
import { postBillTx, postExpenseTx, postPaymentEmisTx } from "@/lib/accounting/documents";
import { jourComptable } from "@/lib/fuseau-quebec";
import { lier } from "@/lib/banque/rapprochement";
import { EXPENSE_CATEGORIES } from "@/lib/receipt-ai";
import { journal } from "@/lib/journal";
import { memoriserAlias, trouverFournisseur } from "@/lib/scan/fournisseur";
import { chercherDoublons } from "@/lib/scan/doublons";
import { marquerEnregistre } from "@/lib/scan/file";
import type { DoublonPossible, LectureRecu, PartRepartition, RecuScanVue, ResultatValidation, ValidationRecu } from "./types";

/** Comptes pour lesquels un projet est exigé (sauf « frais généraux ») : Matériaux 5000, Sous-traitance 5100. */
export const NUMEROS_PROJET_EXIGE = new Set(["5000", "5100"]);
const COMPTE_CTI = "1300";
const COMPTE_RTI = "1310";

/** Refus attendu (message pour l'utilisateur, jamais journalisé comme une panne). */
class RefusEnregistrement extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefusEnregistrement";
  }
}

const D = (v: number) => new Prisma.Decimal(Math.round(v * 100) / 100);
const cents = (n: number) => Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
const pad = (n: number) => String(n).padStart(6, "0");
/** 1234.5 → « 1 234,50 $ ». */
export const argent = (n: number) => `${cents(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ")} $`;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** Part à enregistrer, catégorie résolue. */
interface PartPrete {
  categorie: string;
  numero: string;
  projectId: string | null;
  montant: number;
  description: string | null;
}

/** Validation normalisée (montants au cent), prête à écrire. */
export interface ValidationPrete {
  mode: "PAYEE" | "A_PAYER";
  date: Date;
  heure: string | null;
  fournisseur: string;
  sousTotal: number;
  tps: number;
  tvq: number;
  pourboire: number;
  /** sousTotal + pourboire (charge avant taxes). */
  charge: number;
  total: number;
  parts: PartPrete[];
  /** Vrai = facture fournisseur (à payer, ou répartie). */
  facture: boolean;
  echeance: Date | null;
}

/**
 * Contrôles PURS de la validation (aucune base) : champs requis, montants, somme des parts, projet exigé pour
 * Matériaux / Sous-traitance. Renvoie un message clair, ou la validation normalisée.
 */
export function preparerValidation(v: ValidationRecu): { ok: true; p: ValidationPrete } | { ok: false; error: string } {
  const fournisseur = (v.fournisseur ?? "").trim();
  if (!fournisseur) return { ok: false, error: "Fournisseur requis." };
  if (v.mode !== "PAYEE" && v.mode !== "A_PAYER") return { ok: false, error: "Mode inconnu (PAYEE ou A_PAYER)." };
  const date = typeof v.date === "string" && JOUR.test(v.date.trim()) ? jourComptable(v.date.trim()) : new Date(NaN);
  if (Number.isNaN(date.getTime())) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
  const heure = v.heure?.trim() || null;
  if (heure && !HEURE.test(heure)) return { ok: false, error: `Heure d'achat invalide (« ${heure} ») : format HH:MM, ex. 14:05.` };

  const nombres = { sousTotal: v.sousTotal, tps: v.tps ?? 0, tvq: v.tvq ?? 0, pourboire: v.pourboire ?? 0 };
  for (const [k, n] of Object.entries(nombres)) {
    if (typeof n !== "number" || !Number.isFinite(n)) return { ok: false, error: `Montant invalide : ${k}.` };
  }
  const sousTotal = cents(nombres.sousTotal);
  const tps = cents(nombres.tps);
  const tvq = cents(nombres.tvq);
  const pourboire = cents(nombres.pourboire);
  const charge = cents(sousTotal + pourboire);
  // Négatif permis = remboursement (note de crédit du fournisseur) ; seul zéro est invalide.
  if (charge === 0) return { ok: false, error: "Montant nul : le sous-total (avant taxes) est requis." };
  const total = cents(charge + tps + tvq);

  const cat = (label: string) => EXPENSE_CATEGORIES.find((c) => c.label === label);
  const repartie = (v.repartition ?? []).length >= 2;
  const brutes: PartRepartition[] = repartie
    ? v.repartition
    : [{ categorie: v.categorie, projectId: v.projectId, montant: charge, description: v.description }];
  const parts: PartPrete[] = [];
  for (const [i, b] of brutes.entries()) {
    const c = cat(b.categorie);
    const nom = repartie ? `Part ${i + 1}` : "Catégorie";
    if (!c) return { ok: false, error: `${nom} : catégorie inconnue (« ${b.categorie ?? ""} »).` };
    if (typeof b.montant !== "number" || !Number.isFinite(b.montant) || cents(b.montant) === 0) return { ok: false, error: `${nom} : montant invalide.` };
    const projectId = b.projectId?.trim() || null;
    if (!projectId && !v.fraisGeneraux && NUMEROS_PROJET_EXIGE.has(c.numero)) {
      return { ok: false, error: `${repartie ? `${nom} (« ${c.label} »)` : `« ${c.label} »`} : choisissez le projet (chantier), ou cochez « frais généraux » si l'achat n'est pour aucun chantier.` };
    }
    parts.push({ categorie: c.label, numero: c.numero, projectId, montant: cents(b.montant), description: b.description?.trim() || null });
  }
  if (repartie) {
    const somme = cents(parts.reduce((s, p) => s + p.montant, 0));
    if (Math.abs(somme - charge) >= 0.005) {
      return { ok: false, error: `La somme des parts (${argent(somme)}) doit égaler le sous-total + pourboire (${argent(charge)}). Écart : ${argent(charge - somme)}.` };
    }
  }

  if (v.mode === "PAYEE" && !v.compteBanqueId) return { ok: false, error: "« Payé par » requis : choisissez le compte ou la carte qui a payé." };
  if (v.mode === "A_PAYER" && v.transactionId) return { ok: false, error: "Une facture à payer plus tard ne se relie pas au relevé : elle n'est pas encore payée." };
  let echeance: Date | null = null;
  if (v.mode === "A_PAYER" && v.echeance?.trim()) {
    echeance = JOUR.test(v.echeance.trim()) ? jourComptable(v.echeance.trim()) : new Date(NaN);
    if (Number.isNaN(echeance.getTime())) return { ok: false, error: "Échéance invalide (AAAA-MM-JJ)." };
    if (echeance.getTime() < date.getTime()) return { ok: false, error: "L'échéance est avant la date de la facture." };
  }

  return {
    ok: true,
    p: { mode: v.mode, date, heure, fournisseur, sousTotal, tps, tvq, pourboire, charge, total, parts, facture: v.mode === "A_PAYER" || repartie, echeance },
  };
}

/** Transaction du relevé : verrou de ligne, puis contrôles (non reliée, même montant, même compte). */
async function transactionARelier(tx: Prisma.TransactionClient, transactionId: string, total: number, compteBanqueId: string) {
  // Verrou de ligne EN PREMIER (deux validations simultanées ne relient jamais la même transaction) ; annulé avec le reste
  // de la transaction si un contrôle refuse.
  await tx.bankTransaction.update({ where: { id: transactionId }, data: { lienAuto: false } }).catch(() => {
    throw new RefusEnregistrement("Transaction du relevé introuvable.");
  });
  const t = await tx.bankTransaction.findUniqueOrThrow({ where: { id: transactionId }, include: { bankAccount: { select: { accountId: true, nom: true } } } });
  if (t.statut === "LIE") throw new RefusEnregistrement("Cette transaction du relevé est déjà reliée à une autre pièce : décochez « relier » ou déliez-la d'abord (Banque).");
  const releve = cents(-Number(t.montant));
  if (Math.abs(releve - total) >= 0.005) throw new RefusEnregistrement(`Le total (${argent(total)}) ne correspond pas à la transaction du relevé (${argent(releve)}).`);
  if (t.bankAccount.accountId !== compteBanqueId) throw new RefusEnregistrement(`« Payé par » doit être le compte de la transaction du relevé (${t.bankAccount.nom}).`);
  return t;
}

function noteDe(v: ValidationRecu, p: ValidationPrete): string {
  const desc = v.description?.trim();
  const cats = [...new Set(p.parts.map((x) => x.categorie))].join(", ");
  // La facture n'a pas de colonne pour l'heure d'achat (la dépense, si : heureAchat) : elle va dans la note.
  const heure = p.facture && p.heure ? ` (achat à ${p.heure})` : "";
  return `[Scan IA] ${cats}${desc ? ` — ${desc.slice(0, 180)}` : ""}${heure}`;
}

/**
 * Enregistre un reçu validé (une transaction). Doublon certain sans `confirmerDoublon` → `{ ok:false, doublons }`.
 * `o.accesBanque` = `accesBanqueCourant()` de l'utilisateur (jamais deviné) : sans lui, aucun lien au relevé.
 */
export async function enregistrerRecu(organizationId: string, userId: string, v: ValidationRecu, o: { accesBanque: boolean }): Promise<ResultatValidation> {
  if (!v || typeof v !== "object") return { ok: false, error: "Validation manquante." };
  const prep = preparerValidation(v);
  if (!prep.ok) return { ok: false, error: prep.error };
  const p = prep.p;
  if (v.transactionId && !o.accesBanque) {
    return { ok: false, error: "Relier au relevé bancaire demande l'accès à la banque : décochez « relier » (la pièce sera rapprochée plus tard par une personne qui y a accès)." };
  }

  const db = prismaPourOrg(prisma, organizationId);
  try {
    // ── Élément de la file : encore à traiter ? Son reçu archivé et sa lecture complète. ─────────────────────────
    let documentId = v.documentId?.trim() || null;
    let lecture: LectureRecu | null = null;
    if (v.recuScanId) {
      const r = await db.recuScan.findUnique({ where: { id: v.recuScanId } });
      if (!r) return { ok: false, error: "Reçu introuvable dans la file (peut-être déjà traité). Rafraîchissez la page." };
      if (r.statut === "ENREGISTRE") return { ok: false, error: `Ce reçu est déjà enregistré${r.numeroCree ? ` (${r.numeroCree})` : ""}.` };
      if (r.statut === "REJETE") return { ok: false, error: "Ce reçu a été rejeté : il ne s'enregistre plus." };
      documentId = r.documentId ?? documentId;
      lecture = (r.lecture as unknown as LectureRecu | null) ?? null;
    }

    // ── Références : comptes, projets, véhicule, reçu archivé (messages clairs au lieu d'une erreur de clé). ─────
    const numeros = [...new Set([...p.parts.map((x) => x.numero), COMPTE_CTI, COMPTE_RTI])];
    const comptes = new Map((await db.account.findMany({ where: { numero: { in: numeros } }, select: { id: true, numero: true } })).map((a) => [a.numero, a.id]));
    for (const n of p.parts.map((x) => x.numero)) if (!comptes.has(n)) return { ok: false, error: `Compte ${n} introuvable dans le plan comptable.` };
    if (p.facture && ((p.tps !== 0 && !comptes.has(COMPTE_CTI)) || (p.tvq !== 0 && !comptes.has(COMPTE_RTI)))) {
      return { ok: false, error: `Comptes de taxes ${COMPTE_CTI} / ${COMPTE_RTI} introuvables dans le plan comptable.` };
    }
    const projets = [...new Set(p.parts.map((x) => x.projectId).filter((x): x is string => !!x))];
    if (projets.length) {
      const trouves = await db.project.count({ where: { id: { in: projets } } });
      if (trouves !== projets.length) return { ok: false, error: "Projet introuvable : choisissez-le de nouveau dans la liste." };
    }
    const vehicleId = v.vehicleId?.trim() || null;
    if (vehicleId && !(await db.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } }))) return { ok: false, error: "Véhicule introuvable." };
    if (documentId && !(await db.document.findUnique({ where: { id: documentId }, select: { id: true } }))) documentId = null;
    if (v.compteBanqueId && !(await db.account.findUnique({ where: { id: v.compteBanqueId }, select: { id: true } }))) {
      return { ok: false, error: "Compte « Payé par » introuvable : choisissez-le de nouveau." };
    }

    // ── Fournisseur reconnu (exact, autre nom déjà vu, puis proche) et doublons. ─────────────────────────────────
    const connu = await trouverFournisseur(db, p.fournisseur);
    const numeroPiece = v.numeroPiece?.trim() || null;
    const doublons: DoublonPossible[] = await chercherDoublons(db, {
      fournisseur: p.fournisseur,
      vendorId: connu?.vendorId ?? null,
      date: v.date.trim(),
      total: p.total,
      numeroPiece,
      saufRecuScanId: v.recuScanId ?? null,
    });
    if (doublons.some((d) => d.certain) && !v.confirmerDoublon) {
      const c = doublons.find((d) => d.certain)!;
      return {
        ok: false,
        error: `Doublon probable : ${c.numero ?? "une pièce"} du ${c.date ?? "?"} (${c.fournisseur ?? p.fournisseur}, ${c.total != null ? argent(c.total) : "?"}) — ${c.raison}. Vérifiez, puis « Enregistrer quand même » si ce n'est pas le même achat.`,
        doublons,
      };
    }

    const scanDonnees = lecture ? (lecture as unknown as Prisma.InputJsonValue) : undefined;
    const projetUnique = projets.length === 1 && p.parts.every((x) => x.projectId === projets[0]) ? projets[0] : null;
    const note = noteDe(v, p);

    const res = await db.$transaction(async (tx) => {
      // File : un seul enregistrement par reçu (verrou de la ligne, refus si déjà traité entre-temps).
      if (v.recuScanId) {
        const r = await tx.recuScan.updateMany({ where: { id: v.recuScanId, statut: { notIn: ["ENREGISTRE", "REJETE"] } }, data: { traiteParId: userId } });
        if (r.count !== 1) throw new RefusEnregistrement("Ce reçu vient d'être traité par quelqu'un d'autre. Rafraîchissez la page.");
      }
      // Relevé vérifié AVANT de créer quoi que ce soit.
      const releve = v.transactionId ? await transactionARelier(tx, v.transactionId, p.total, v.compteBanqueId!) : null;

      let vendorId = connu?.vendorId ?? null;
      if (!vendorId) vendorId = (await tx.vendor.create({ data: { organizationId, nom: p.fournisseur } })).id;
      for (const nomLu of new Set([lecture?.fournisseur?.trim(), p.fournisseur].filter((x): x is string => !!x))) {
        await memoriserAlias(tx, vendorId, nomLu);
      }

      let expenseId: string | undefined;
      let billId: string | undefined;
      let numero: string;
      let relie = false;

      if (!p.facture) {
        // ── Dépense payée, une catégorie ─────────────────────────────────────────────────────────────────────
        const part = p.parts[0];
        const seq = await nextSequence(tx, "expense", organizationId);
        const exp = await tx.expense.create({
          data: {
            organizationId,
            numero: `DEP-${pad(seq)}`,
            date: p.date,
            heureAchat: p.heure,
            numeroPiece,
            scanDonnees,
            vendorId,
            compteId: comptes.get(part.numero)!,
            montant: D(p.charge),
            tps: D(p.tps),
            tvq: D(p.tvq),
            total: D(p.total),
            taxCodeId: null, // taxes EXACTES du reçu : postExpenseTx les honore
            compteBanqueId: v.compteBanqueId!,
            projectId: part.projectId,
            vehicleId,
            odometre: v.odometre != null && Number.isFinite(v.odometre) ? Math.round(v.odometre) : null,
            litres: v.litres != null && Number.isFinite(v.litres) ? new Prisma.Decimal(v.litres) : null,
            receiptDocumentId: documentId,
            note,
            createdById: userId,
          },
        });
        await postExpenseTx(tx, exp.id, { createdById: userId, organizationId });
        if (releve) {
          await lier(tx, releve.id, "EXPENSE", exp.id, false);
          relie = true;
        }
        expenseId = exp.id;
        numero = exp.numero;
      } else {
        // ── Facture fournisseur (à payer, ou répartie) ───────────────────────────────────────────────────────
        // Forme « scalaire » comme comptabilite/actions.ts (écriture imbriquée : organizationId posé à la main).
        const lignes: { organizationId: string; description: string; quantite: Prisma.Decimal; prixUnitaire: Prisma.Decimal; montant: Prisma.Decimal; compteId: string; taxCodeId: null; projectId: string | null; ordre: number }[] = [];
        const ligne = (description: string, montant: number, compteId: string, projectId: string | null) =>
          lignes.push({ organizationId, description, quantite: D(1), prixUnitaire: D(montant), montant: D(montant), compteId, taxCodeId: null, projectId, ordre: lignes.length });
        for (const x of p.parts) ligne(x.description ?? x.categorie, x.montant, comptes.get(x.numero)!, x.projectId);
        if (p.tps !== 0) ligne("TPS du reçu (CTI)", p.tps, comptes.get(COMPTE_CTI)!, null);
        if (p.tvq !== 0) ligne("TVQ du reçu (RTI)", p.tvq, comptes.get(COMPTE_RTI)!, null);

        const seq = await nextSequence(tx, "bill", organizationId);
        const bill = await tx.bill.create({
          data: {
            organizationId,
            numero: `FF-${pad(seq)}`,
            numeroFournisseur: numeroPiece,
            vendorId,
            projectId: projetUnique,
            vehicleId,
            date: p.date,
            dateEcheance: p.echeance,
            statut: "A_PAYER",
            sousTotal: D(p.charge),
            tps: D(p.tps),
            tvq: D(p.tvq),
            total: D(p.total),
            notes: note,
            documentId,
            scanDonnees,
            createdById: userId,
            lignes: { create: lignes },
          },
        });
        await postBillTx(tx, bill.id, { createdById: userId, organizationId });
        if (p.mode === "PAYEE") {
          const pseq = await nextSequence(tx, "payment", organizationId);
          const pay = await tx.payment.create({
            data: {
              organizationId,
              numero: `PAY-${pad(pseq)}`,
              sens: "EMIS",
              montant: D(p.total),
              compteBanqueId: v.compteBanqueId!,
              billId: bill.id,
              date: p.date,
              note: `Payée au comptant (reçu scanné ${bill.numero})`,
              createdById: userId,
            },
          });
          await postPaymentEmisTx(tx, pay.id, { createdById: userId, organizationId });
          await tx.bill.update({ where: { id: bill.id }, data: { statut: "PAYEE" } });
          if (releve) {
            await lier(tx, releve.id, "PAYMENT", pay.id, false);
            relie = true;
          }
        }
        billId = bill.id;
        numero = bill.numero;
      }

      // Relevé d'odomètre plus récent → véhicule à jour.
      if (vehicleId && v.odometre != null && Number.isFinite(v.odometre)) {
        const veh = await tx.vehicle.findUnique({ where: { id: vehicleId }, select: { odometre: true } });
        if (veh && (veh.odometre == null || v.odometre > veh.odometre)) await tx.vehicle.update({ where: { id: vehicleId }, data: { odometre: Math.round(v.odometre) } });
      }
      // Le reçu suit le chantier (documents / chronologie du projet) quand il n'y en a qu'un.
      if (documentId && projetUnique) await tx.document.update({ where: { id: documentId }, data: { projectId: projetUnique } });
      if (v.recuScanId) await marquerEnregistre(tx, v.recuScanId, { expenseId, billId, numero, parId: userId });
      return { expenseId, billId, numero, relie };
    });

    return { ok: true, expenseId: res.expenseId, billId: res.billId, numero: res.numero, relie: res.relie };
  } catch (e) {
    if (e instanceof RefusEnregistrement || e instanceof PostingError) return { ok: false, error: e.message };
    const code = (e as { code?: string } | null)?.code;
    if (code === "P2002") return { ok: false, error: "Cette pièce est déjà reliée (doublon) : rafraîchissez la page et vérifiez la liste des dépenses." };
    journal.error(`[scan] enregistrement du reçu impossible (organisation ${organizationId}, file ${v.recuScanId ?? "-"})`, e);
    return { ok: false, error: `Enregistrement impossible : ${(e as Error)?.message?.slice(0, 200) || "erreur inconnue"}. Rien n'a été comptabilisé.` };
  }
}

// ── « Valider les sûrs » : validation construite depuis la lecture et les suggestions ─────────────────────────────

/**
 * Validation d'un élément « sûr » de la file, sans intervention (PUR) : lecture + suggestions. Projet = la première
 * suggestion (sinon celui indiqué par le terrain) ; « Payé par » = suggestion ; transaction du relevé reliée seulement
 * si elle est unique, au même compte, et que l'utilisateur a accès à la banque. Sinon : raison pour le bilan.
 */
export function validationDepuisVue(vue: RecuScanVue, o: { accesBanque: boolean }): { ok: true; v: ValidationRecu } | { ok: false; raison: string } {
  if (vue.statut !== "LU") return { ok: false, raison: vue.statut === "A_LIRE" ? "Lecture en cours." : vue.statut === "ERREUR" ? "Lecture en erreur : relire." : "Déjà traité." };
  if (!vue.sur) return { ok: false, raison: "Pas sûr : à vérifier à la main." };
  const l = vue.lecture;
  const s = vue.suggestions;
  if (!l || !s) return { ok: false, raison: "Lecture absente." };
  if (!l.date) return { ok: false, raison: "Date non lue." };
  const fournisseur = s.fournisseur?.nom ?? l.fournisseur;
  if (!fournisseur) return { ok: false, raison: "Fournisseur non lu." };
  // Mémoire du fournisseur d'abord (même ordre que le formulaire) ; si l'IA lit une autre catégorie, un humain tranche.
  const habituelle = s.fournisseur?.categorieHabituelle ?? null;
  if (habituelle && l.categorie && habituelle !== l.categorie) {
    return { ok: false, raison: `Catégorie à confirmer : lue « ${l.categorie} », habituelle chez ce fournisseur « ${habituelle} ».` };
  }
  const categorie = habituelle ?? l.categorie ?? null;
  const cat = EXPENSE_CATEGORIES.find((c) => c.label === categorie);
  if (!cat) return { ok: false, raison: "Catégorie à choisir." };
  const tps = l.tps ?? 0;
  const tvq = l.tvq ?? 0;
  const pourboire = l.pourboire ?? 0;
  const sousTotal = l.sousTotal ?? (l.total != null ? cents(l.total - tps - tvq - pourboire) : null);
  if (sousTotal == null) return { ok: false, raison: "Montants non lus." };
  const mode: "PAYEE" | "A_PAYER" = l.aPayer ? "A_PAYER" : "PAYEE";
  if (mode === "PAYEE" && !s.compteBanqueId) return { ok: false, raison: "« Payé par » inconnu : à choisir." };
  const projectId = s.projets[0]?.projectId ?? vue.projetIndiqueId ?? null;
  if (!projectId && NUMEROS_PROJET_EXIGE.has(cat.numero)) return { ok: false, raison: `Projet à choisir (« ${cat.label} »).` };
  const unique = mode === "PAYEE" && o.accesBanque ? s.transactions.find((t) => t.unique && t.compteBanqueId === s.compteBanqueId) : undefined;
  return {
    ok: true,
    v: {
      recuScanId: vue.id,
      mode,
      date: l.date,
      heure: l.heure,
      fournisseur,
      categorie: cat.label,
      description: l.description,
      sousTotal,
      tps,
      tvq,
      pourboire,
      compteBanqueId: mode === "PAYEE" ? s.compteBanqueId : null,
      projectId,
      fraisGeneraux: false,
      vehicleId: null,
      odometre: null,
      litres: l.litres,
      numeroPiece: l.numeroPiece,
      echeance: mode === "A_PAYER" ? l.echeance : null,
      repartition: [],
      transactionId: unique?.transactionId ?? null,
      confirmerDoublon: false,
      documentId: vue.documentId,
    },
  };
}

// ── Ménage : reçus archivés sans pièce, dépenses récentes sans reçu ───────────────────────────────────────────────

/** Préfixe du nom des reçus archivés par le scanner (app/api/ai/depense-scan). */
export const PREFIXE_RECU = "Reçu — ";
export const JOURS_MENAGE = 90;
const STATUTS_EN_ATTENTE = ["A_LIRE", "LU", "ERREUR"];

export interface MenageScanner {
  /** Reçus archivés par le scan reliés à aucune dépense, facture fournisseur ni reçu en attente dans la file. */
  recusSansDepense: { documentId: string; nom: string; type: string | null; creeLe: string; projectId: string | null }[];
  /** Dépenses des 90 derniers jours sans reçu joint (hors dépenses récurrentes). */
  depensesSansRecu: { id: string; numero: string; date: string; fournisseur: string | null; total: number; projectId: string | null; note: string | null }[];
}

export async function menageRecus(organizationId: string, o: { limite?: number } = {}): Promise<MenageScanner> {
  const db = prismaPourOrg(prisma, organizationId);
  const limite = Math.min(Math.max(o.limite ?? 100, 1), 300);
  const docs = await db.document.findMany({
    where: { nom: { startsWith: PREFIXE_RECU } },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, nom: true, type: true, createdAt: true, projectId: true },
  });
  const ids = docs.map((d) => d.id);
  const [depenses, factures, file] = ids.length
    ? await Promise.all([
        db.expense.findMany({ where: { receiptDocumentId: { in: ids } }, select: { receiptDocumentId: true } }),
        db.bill.findMany({ where: { documentId: { in: ids } }, select: { documentId: true } }),
        db.recuScan.findMany({ where: { documentId: { in: ids }, statut: { in: STATUTS_EN_ATTENTE } }, select: { documentId: true } }),
      ])
    : [[], [], []];
  const relies = new Set<string>([
    ...depenses.map((x) => x.receiptDocumentId),
    ...factures.map((x) => x.documentId),
    ...file.map((x) => x.documentId),
  ].filter((x): x is string => !!x));
  const depuis = new Date(Date.now() - JOURS_MENAGE * 86_400_000);
  const sansRecu = await db.expense.findMany({
    where: { date: { gte: depuis }, receiptDocumentId: null, recurringExpenseId: null },
    orderBy: { date: "desc" },
    take: limite,
    select: { id: true, numero: true, date: true, total: true, projectId: true, note: true, vendor: { select: { nom: true } } },
  });
  return {
    recusSansDepense: docs
      .filter((d) => !relies.has(d.id))
      .slice(0, limite)
      .map((d) => ({ documentId: d.id, nom: d.nom, type: d.type, creeLe: d.createdAt.toISOString(), projectId: d.projectId })),
    depensesSansRecu: sansRecu.map((e) => ({
      id: e.id,
      numero: e.numero,
      date: e.date.toISOString().slice(0, 10),
      fournisseur: e.vendor?.nom ?? null,
      total: Number(e.total),
      projectId: e.projectId,
      note: e.note,
    })),
  };
}

/**
 * Joint un reçu archivé à une dépense déjà saisie (ménage). Ne touche ni aux montants ni à l'écriture. Le reçu suit le
 * chantier de la dépense ; un élément de la file encore en attente pour ce reçu est marqué enregistré (cette dépense).
 */
export async function joindreRecuDepense(organizationId: string, userId: string, expenseId: string, documentId: string): Promise<{ ok: boolean; error?: string; id?: string }> {
  if (typeof expenseId !== "string" || !expenseId.trim() || typeof documentId !== "string" || !documentId.trim()) return { ok: false, error: "Dépense et reçu requis." };
  const db = prismaPourOrg(prisma, organizationId);
  const exp = await db.expense.findUnique({ where: { id: expenseId.trim() }, select: { id: true, numero: true, projectId: true, receiptDocumentId: true } });
  if (!exp) return { ok: false, error: "Dépense introuvable." };
  if (exp.receiptDocumentId) return { ok: false, error: `La dépense ${exp.numero} a déjà un reçu joint.` };
  const doc = await db.document.findUnique({ where: { id: documentId.trim() }, select: { id: true, projectId: true } });
  if (!doc) return { ok: false, error: "Reçu introuvable dans les documents." };
  try {
    await db.$transaction(async (tx) => {
      const r = await tx.expense.updateMany({ where: { id: exp.id, receiptDocumentId: null }, data: { receiptDocumentId: doc.id } });
      if (r.count !== 1) throw new RefusEnregistrement(`La dépense ${exp.numero} vient de recevoir un reçu.`);
      if (exp.projectId && !doc.projectId) await tx.document.update({ where: { id: doc.id }, data: { projectId: exp.projectId } });
      const enAttente = await tx.recuScan.findMany({ where: { documentId: doc.id, statut: { in: STATUTS_EN_ATTENTE } }, select: { id: true } });
      for (const r2 of enAttente) await marquerEnregistre(tx, r2.id, { expenseId: exp.id, numero: exp.numero, parId: userId });
    });
  } catch (e) {
    if (e instanceof RefusEnregistrement) return { ok: false, error: e.message };
    throw e;
  }
  return { ok: true, id: exp.id };
}
