"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { aAjouterSelonJourMontant, lireReleveCsv, type MappageCsv, type ParsedTx } from "@/lib/accounting/bank";
import { exigerAccesBanque, exigerResponsableFinances, FinancesPrivees } from "@/lib/finances-privees/verrou";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { ignorerErreur } from "@/lib/journal";
import { importerTransactionsAutoCore } from "@/lib/compta-chrome/import";

// L2B-24 : toutes ces fonctions passent par action() (rôle, fonction incluse, erreurs en français). Le contrôle de la
// fonction « comptabilite » (module 13 R6) est fait par action() d'après le nom.

interface Res { ok: boolean; error?: string; id?: string; count?: number }

/** Banque privée (plan 20) : refus en message clair (et non « erreur inattendue ») si l'utilisateur n'y a pas droit. */
function refusBanque(responsable: boolean = false): Promise<{ ok: false; error: string } | null> {
  return (responsable ? exigerResponsableFinances() : exigerAccesBanque()).then(
    () => null,
    (e: unknown) => {
      if (e instanceof FinancesPrivees) return { ok: false as const, error: e.message };
      throw e;
    },
  );
}

// ── Clôture de période ───────────────────────────────────────────────────────
export const closePeriod = action({ nom: "comptabilite.closePeriod", roles: rolesPour("comptabilite.ecriture") }, () => async (user, dateStr: string, note?: string): Promise<Res> => {
  if (!dateStr) return { ok: false, error: "Date requise." };
  const dateCloture = new Date(`${dateStr}T23:59:59.999Z`); // fin du jour UTC = fin du jour comptable (pièces à midi ou minuit UTC)
  if (Number.isNaN(dateCloture.getTime())) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const last = await db.periodClosing.findFirst({ orderBy: { dateCloture: "desc" } });
  if (last && dateCloture <= last.dateCloture) return { ok: false, error: `Une clôture existe déjà au ${last.dateCloture.toISOString().slice(0, 10)} ou après.` };
  const c = await db.periodClosing.create({ data: { organizationId, dateCloture, note: note || null, closedById: user.id } });
  revalidatePath("/comptabilite/cloture");
  return { ok: true, id: c.id };
});

/** Réouvre la dernière période (réservé ADMIN ; SUPERADMIN passe toujours). */
export const reopenLastPeriod = action({ nom: "comptabilite.reopenLastPeriod", roles: ["ADMIN"] }, () => async (): Promise<Res> => {
  const db = prismaPourOrg(prisma, await getOrgId());
  const last = await db.periodClosing.findFirst({ orderBy: { dateCloture: "desc" } });
  if (!last) return { ok: false, error: "Aucune clôture à annuler." };
  await db.periodClosing.delete({ where: { id: last.id } });
  revalidatePath("/comptabilite/cloture");
  return { ok: true };
});

// ── Comptes bancaires + rapprochement ────────────────────────────────────────
const SOURCES_AUTO = ["accesd", "bnc"] as const;

/**
 * `sourceChrome` + `refExterne` (plan 20) : relie le compte au téléchargement automatique du poste local (portail bancaire, carte de crédit).
 * Réservé au responsable des finances de Exemple : pour toute autre entreprise ou tout autre utilisateur, refusé.
 */
export const createBankAccount = action({ nom: "comptabilite.createBankAccount", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, nom: string, accountId: string, numeroCompte?: string, sourceChrome?: string, refExterne?: string): Promise<Res> => {
  const refus = await refusBanque(); // plan 20 : banque de Exemple = l'administrateur désigné seulement
  if (refus) return refus;
  if (!nom?.trim() || !accountId) return { ok: false, error: "Nom et compte GL requis." };
  const source = sourceChrome?.trim() || null;
  const ref = refExterne?.trim() || null;
  if (source) {
    const refusResp = await refusBanque(true); // services du poste local : jamais pour une autre entreprise
    if (refusResp) return refusResp;
    if (!(SOURCES_AUTO as readonly string[]).includes(source)) return { ok: false, error: "Source automatique inconnue (accesd ou bnc)." };
    if (!ref) {
      const { erreurNumeroPortailRequis, numeroComptePortail } = await import("@/lib/banque/numero-compte-portail");
      return { ok: false, error: erreurNumeroPortailRequis(await numeroComptePortail(await getOrgId())) };
    }
  }
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const ba = await db.bankAccount.create({
    data: { organizationId, nom: nom.trim(), accountId, numeroCompte: numeroCompte || null, sourceChrome: source, refExterne: source ? ref : null },
  });
  revalidatePath("/comptabilite/banque");
  return { ok: true, id: ba.id };
});

export interface OptionsImportCsv {
  /** Colonnes à lire (index à partir de 0) ; défaut : en-tête du fichier, ou date | description | montant à 3 colonnes. */
  mappage?: MappageCsv;
  /** Vrai : lit seulement (colonnes détectées, 10 premières lignes, doublons), sans rien importer. */
  apercu?: boolean;
}

interface ImportCsvRes extends Res {
  /** Transactions déjà présentes dans le compte (même jour, même montant) : non réimportées. */
  ignorees?: number;
  lignesIllisibles?: number;
  apercu?: { entetes: string[] | null; mappage: MappageCsv | null; lignes: { date: string; description: string; montant: number }[]; total: number; nouvelles: number };
}

/** Transactions du compte autour des dates du fichier (± 1 jour), pour le dédoublonnage par (jour, montant). */
async function enBaseAutour(db: Prisma.TransactionClient, bankAccountId: string, txs: ParsedTx[]) {
  const t = txs.map((x) => x.date.getTime());
  const rows = await db.bankTransaction.findMany({
    where: { bankAccountId, date: { gte: new Date(Math.min(...t) - 86_400_000), lte: new Date(Math.max(...t) + 86_400_000) } },
    select: { date: true, montant: true },
  });
  return rows.map((r) => ({ date: r.date, montant: Number(r.montant) }));
}

/**
 * Import manuel d'un relevé CSV (L2B-24) : vrai découpage CSV (guillemets, milliers), colonnes lues dans l'en-tête
 * (montant OU retrait / dépôt ; le solde n'est jamais lu) ou données par `options.mappage` ; les transactions déjà dans
 * le compte (même jour, même montant) sont ignorées et comptées : réimporter le même relevé n'ajoute rien.
 * `options.apercu` : ne fait que lire. Aucune écriture comptable.
 */
export const importBankCsv = action({ nom: "comptabilite.importBankCsv", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, bankAccountId: string, csvText: string, options: OptionsImportCsv = {}): Promise<ImportCsvRes> => {
  const refus = await refusBanque(); // plan 20 : banque de Exemple = l'administrateur désigné seulement
  if (refus) return refus;
  const lu = lireReleveCsv(csvText ?? "", options.mappage);
  if (lu.erreur) return { ok: false, error: lu.erreur };
  if (lu.transactions.length === 0) {
    return { ok: false, error: "Aucune transaction reconnue (attendu : un en-tête date, description, montant — ou retrait et dépôt — ou 3 colonnes date, description, montant)." };
  }
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  // Compte bancaire d'une autre organisation = introuvable.
  await db.bankAccount.findUniqueOrThrow({ where: { id: bankAccountId }, select: { id: true } });

  if (options.apercu) {
    const { nouvelles } = aAjouterSelonJourMontant(lu.transactions, await enBaseAutour(db as unknown as Prisma.TransactionClient, bankAccountId, lu.transactions));
    return {
      ok: true,
      count: 0,
      lignesIllisibles: lu.lignesIgnorees,
      apercu: {
        entetes: lu.entetes,
        mappage: lu.mappage,
        lignes: lu.transactions.slice(0, 10).map((t) => ({ date: t.date.toISOString().slice(0, 10), description: t.description, montant: t.montant })),
        total: lu.transactions.length,
        nouvelles: nouvelles.length,
      },
    };
  }

  const { ajoutees, ignorees } = await db.$transaction(async (tx) => {
    // Deux imports du même relevé en même temps : le second attend puis voit les transactions du premier.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import-csv:${organizationId}:${bankAccountId}`}))`;
    const { nouvelles, ignorees } = aAjouterSelonJourMontant(lu.transactions, await enBaseAutour(tx, bankAccountId, lu.transactions));
    if (nouvelles.length) {
      await tx.bankTransaction.createMany({
        data: nouvelles.map((t) => ({ organizationId, bankAccountId, date: t.date, description: t.description, montant: new Prisma.Decimal(t.montant) })),
      });
    }
    return { ajoutees: nouvelles.length, ignorees };
  });
  revalidatePath(`/comptabilite/banque/${bankAccountId}`);
  return { ok: true, count: ajoutees, ignorees, lignesIllisibles: lu.lignesIgnorees };
});

export const toggleReconcile = action({ nom: "comptabilite.toggleReconcile", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, txId: string): Promise<Res> => {
  const refus = await refusBanque(); // plan 20 : banque de Exemple = l'administrateur désigné seulement
  if (refus) return refus;
  const db = prismaPourOrg(prisma, await getOrgId());
  const t = await db.bankTransaction.findUniqueOrThrow({ where: { id: txId } });
  await db.bankTransaction.update({ where: { id: txId }, data: { rapproche: !t.rapproche } });
  revalidatePath(`/comptabilite/banque/${t.bankAccountId}`);
  return { ok: true };
});

// ── Import automatique des transactions (plan 20, poste local) ───────────────────────
interface ImportRes extends Res { ajoutees?: number; ignorees?: number; sessionsExpirees?: string[]; incomplet?: boolean }

/**
 * Plan 20 : pour chaque compte bancaire relié (sourceChrome), télécharge les nouvelles transactions depuis la
 * dernière importée et les ajoute (sans écriture comptable). Session expirée = l'admin alerté, aucun blocage.
 * Réservé à l'administrateur désigné (exigerResponsableFinances).
 */
export const importerTransactionsAuto = action({ nom: "comptabilite.importerTransactionsAuto", roles: rolesPour("comptabilite.ecriture") }, () => async (): Promise<ImportRes> => {
  const refus = await refusBanque(true); // plan 20 : services du poste local = Alex Admin, entreprise Exemple SEULEMENT
  if (refus) return refus;
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const r = await importerTransactionsAutoCore(db, organizationId);
  if (r.sessionsExpirees.length) {
    await texterAdminSeulement(`Exemple — reconnecte ${r.sessionsExpirees.join(", ")} sur le poste local (Exemple-Compta) : session expirée, import des transactions en attente.`).catch(ignorerErreur("import-bancaire"));
  }
  revalidatePath("/comptabilite/banque");
  return { ok: r.ok, error: r.error, ajoutees: r.ajoutees, ignorees: r.ignorees, sessionsExpirees: r.sessionsExpirees, incomplet: r.incomplet };
});
