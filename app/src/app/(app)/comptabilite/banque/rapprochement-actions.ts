"use server";

/**
 * Plan 20 étape 3 — actions du rapprochement bancaire : relier une transaction du relevé à la dépense ou au paiement
 * déjà saisi (jamais de doublon), ou créer la dépense manquante DEPUIS la transaction (liée d'office).
 * Chez Exemple : l'administrateur désigné seulement (exigerAccesBanque), en plus du rôle finance et de la fonction comptabilité.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { peutVoirBanqueDe, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";
import { candidatsPour, delier, lier, montantsExactsDepuisTtc, rapprocherCompte, type TypeLien } from "@/lib/banque/rapprochement";
import { SANS_DEPENSE, cataloguer, type CategorieBanque } from "@/lib/banque/cataloguer";
import { Prisma } from "@prisma/client";
import { nextSequence } from "@/lib/accounting/posting";
import { postExpenseTx } from "@/lib/accounting/documents";
import { jourComptable } from "@/lib/fuseau-quebec";
import type { SessionUser } from "@/lib/session";

interface Res { ok: boolean; error?: string; id?: string }

async function contexte(user: SessionUser) {
  if (!peutVoirBanqueDe(user)) return { refus: MESSAGE_FINANCES_PRIVEES } as const;
  const organizationId = await getOrgId();
  return { db: prismaPourOrg(prisma, organizationId), organizationId } as const;
}

const rafraichir = (bankAccountId: string) => {
  revalidatePath(`/comptabilite/banque/${bankAccountId}`);
  revalidatePath("/comptabilite/banque");
};

/** Catalogue et rapproche tout le compte : liens d'office (correspondance unique), propositions, à classer. */
export const rapprocherCompteBancaire = action({ nom: "comptabilite.rapprocherCompte", roles: "finance" }, () => async (user, bankAccountId: string) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const ba = await c.db.bankAccount.findUnique({ where: { id: String(bankAccountId) }, select: { id: true } });
  if (!ba) return { ok: false, error: "Compte bancaire introuvable." };
  const bilan = await rapprocherCompte(c.db, ba.id);
  rafraichir(ba.id);
  return { ok: true, ...bilan };
});

/** Candidats (dépenses, paiements au même montant) pour une transaction : pour choisir à la main. */
export const candidatsTransaction = action({ nom: "comptabilite.candidatsTransaction", roles: "finance" }, () => async (user, txId: string) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const t = await c.db.bankTransaction.findUnique({ where: { id: String(txId) }, include: { bankAccount: { select: { accountId: true, account: { select: { type: true } } } } } });
  if (!t) return { ok: false, error: "Transaction introuvable." };
  const cat = cataloguer(t.description, Number(t.montant), { carte: t.bankAccount.account.type === "PASSIF" });
  const candidats = await candidatsPour(c.db, { id: t.id, date: t.date, montant: t.montant, contrepartie: cat.contrepartie }, t.bankAccount.accountId);
  return {
    ok: true,
    candidats: candidats.map((x) => ({ type: x.type, id: x.id, numero: x.numero, date: x.date.toISOString().slice(0, 10), nom: x.nom, score: x.score })),
  };
});

/** Relie la transaction à UNE dépense ou UN paiement (confirmation d'une proposition, ou choix à la main). */
export const lierTransaction = action({ nom: "comptabilite.lierTransaction", roles: "finance" }, () => async (user, txId: string, type: string, id: string): Promise<Res> => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  if (type !== "EXPENSE" && type !== "PAYMENT") return { ok: false, error: "Type de lien inconnu." };
  const t = await c.db.bankTransaction.findUnique({ where: { id: String(txId) }, include: { bankAccount: { select: { accountId: true, account: { select: { type: true } } } } } });
  if (!t) return { ok: false, error: "Transaction introuvable." };
  // Le candidat doit vraiment correspondre (même montant, même compte de paiement) : pas de lien arbitraire.
  const cat = cataloguer(t.description, Number(t.montant), { carte: t.bankAccount.account.type === "PASSIF" });
  const candidats = await candidatsPour(c.db, { id: t.id, date: t.date, montant: t.montant, contrepartie: cat.contrepartie }, t.bankAccount.accountId);
  if (!candidats.some((x) => x.type === type && x.id === id)) return { ok: false, error: "Cette pièce ne correspond pas à la transaction (montant, compte ou date), ou elle est déjà reliée ailleurs." };
  try {
    await lier(c.db, t.id, type as TypeLien, String(id), false);
  } catch {
    return { ok: false, error: "Cette pièce est déjà reliée à une autre transaction." };
  }
  rafraichir(t.bankAccountId);
  return { ok: true };
});

export const delierTransaction = action({ nom: "comptabilite.delierTransaction", roles: "finance" }, () => async (user, txId: string): Promise<Res> => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const t = await c.db.bankTransaction.findUnique({ where: { id: String(txId) }, select: { id: true, bankAccountId: true } });
  if (!t) return { ok: false, error: "Transaction introuvable." };
  await delier(c.db, t.id);
  rafraichir(t.bankAccountId);
  return { ok: true };
});

/** Transaction qui ne demande aucune pièce (transfert entre comptes, paiement de la carte, mouvement personnel). */
export const ignorerTransaction = action({ nom: "comptabilite.ignorerTransaction", roles: "finance" }, () => async (user, txId: string, ignorer: boolean = true): Promise<Res> => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const t = await c.db.bankTransaction.findUnique({ where: { id: String(txId) }, select: { id: true, bankAccountId: true, statut: true } });
  if (!t) return { ok: false, error: "Transaction introuvable." };
  if (t.statut === "LIE") return { ok: false, error: "Transaction déjà reliée : la délier d'abord." };
  await c.db.bankTransaction.update({ where: { id: t.id }, data: { statut: ignorer ? "IGNORE" : "A_CLASSER", lienType: null, lienId: null } });
  rafraichir(t.bankAccountId);
  return { ok: true };
});

export interface DepenseDepuisTransaction {
  compteId: string;
  taxCodeId?: string | null;
  vendorId?: string | null;
  projectId?: string | null;
  note?: string | null;
}

/**
 * Crée la dépense qui manque à partir d'une SORTIE du relevé (date, total et compte de paiement repris de la
 * transaction), puis la relie : la même transaction ne peut plus servir à une 2e dépense.
 * L2B-22 : total EXACT du relevé au cent (HT, TPS, TVQ ajustée), création + écriture + lien dans UNE transaction,
 * sous un verrou par transaction bancaire : un 2e clic attend puis est refusé (déjà reliée).
 */
export const creerDepenseDepuisTransaction = action({ nom: "comptabilite.creerDepenseDepuisTransaction", roles: "finance" }, () => async (user, txId: string, payload: DepenseDepuisTransaction): Promise<Res> => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const t = await c.db.bankTransaction.findUnique({ where: { id: String(txId) }, include: { bankAccount: { select: { accountId: true, account: { select: { type: true } } } } } });
  if (!t) return { ok: false, error: "Transaction introuvable." };
  if (t.statut === "LIE") return { ok: false, error: "Transaction déjà reliée à une pièce." };
  const ttc = -Number(t.montant);
  if (!(ttc > 0)) return { ok: false, error: "Seule une sortie d'argent peut devenir une dépense." };
  const cat = cataloguer(t.description, Number(t.montant), { carte: t.bankAccount.account.type === "PASSIF" });
  if (SANS_DEPENSE.has(cat.categorie as CategorieBanque)) return { ok: false, error: "Ce type de mouvement n'est pas une dépense (transfert, paiement de la carte…) : l'ignorer plutôt." };
  if (!payload?.compteId) return { ok: false, error: "Compte de charge requis." };
  // Audit 2e organisation (E1) : fournisseur et projet reçus vérifiés dans l'organisation (le compte l'est à la comptabilisation).
  const introuvable = await premierIntrouvable(c.db, [["vendor", payload.vendorId, "Fournisseur"], ["project", payload.projectId, "Projet"]]);
  if (introuvable) return { ok: false, error: introuvable };

  const taxCode = payload.taxCodeId ? await c.db.taxCode.findUnique({ where: { id: payload.taxCodeId } }) : null;
  const m = montantsExactsDepuisTtc(ttc, taxCode ? Number(taxCode.tauxTps) : 0, taxCode ? Number(taxCode.tauxTvq) : 0);
  const { organizationId } = c;

  let expenseId: string;
  try {
    expenseId = await c.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`banque:depuis-releve:${organizationId}:${t.id}`}))`;
      const encore = await tx.bankTransaction.findUniqueOrThrow({ where: { id: t.id }, select: { statut: true } });
      if (encore.statut === "LIE") throw new Error("Transaction déjà reliée à une pièce.");
      const seq = await nextSequence(tx, "expense", organizationId);
      const exp = await tx.expense.create({
        data: {
          organizationId,
          numero: `DEP-${String(seq).padStart(6, "0")}`,
          date: jourComptable(t.date),
          compteId: payload.compteId,
          montant: new Prisma.Decimal(m.ht), tps: new Prisma.Decimal(m.tps), tvq: new Prisma.Decimal(m.tvq), total: new Prisma.Decimal(m.total),
          taxCodeId: null, // montants exacts du relevé : pas de recalcul par code (sinon le total s'écarte d'un cent)
          projectId: payload.projectId || null,
          compteBanqueId: t.bankAccount.accountId,
          vendorId: payload.vendorId || null,
          note: (payload.note?.trim() || `Relevé bancaire : ${t.description}`).slice(0, 300),
          createdById: user.id,
        },
      });
      await postExpenseTx(tx, exp.id, { createdById: user.id, organizationId });
      await lier(tx, t.id, "EXPENSE", exp.id, false);
      return exp.id;
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message || "La dépense n'a pas pu être créée." };
  }
  rafraichir(t.bankAccountId);
  revalidatePath("/comptabilite/depenses");
  return { ok: true, id: expenseId };
});
