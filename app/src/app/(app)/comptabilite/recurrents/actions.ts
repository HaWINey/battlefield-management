"use server";

import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { revalidatePath } from "next/cache";
import type { FrequenceRecurrence, MethodeAmortissement } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { PostingError } from "@/lib/accounting/posting";
import {
  postAmortissementTx,
  postLaborTx,
} from "@/lib/accounting/documents";
import { genererRecurrenceDueTx } from "@/lib/accounting/recurrents";
import { journal } from "@/lib/journal";
import { debutJourQuebec, finJourQuebec, jourComptable } from "@/lib/fuseau-quebec";

interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

// ── Dépenses récurrentes ─────────────────────────────────────────────────────

export interface RecurringPayload {
  nom: string;
  compteId: string;
  montant: number;
  taxCodeId?: string | null;
  compteBanqueId: string;
  vendorId?: string | null;
  projectId?: string | null;
  frequence: FrequenceRecurrence;
  prochaineDate: string; // YYYY-MM-DD
}

export const createRecurring = action({ nom: "comptabilite.recurrents.createRecurring", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, payload: RecurringPayload): Promise<ActionResult> => {
  if (!payload.nom.trim()) return { ok: false, error: "Le nom est requis." };
  if (!payload.compteId || !payload.compteBanqueId) return { ok: false, error: "Compte de charge et compte payeur requis." };
  if (!(payload.montant > 0)) return { ok: false, error: "Montant invalide." };
  if (!payload.prochaineDate) return { ok: false, error: "Première date requise." };
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  // Audit 2e organisation (E1) : chaque lien reçu doit exister dans l'organisation avant l'écriture.
  const introuvable = await premierIntrouvable(db, [
    ["account", payload.compteId, "Compte de charge"], ["account", payload.compteBanqueId, "Compte payeur"], ["taxCode", payload.taxCodeId, "Code de taxe"],
    ["vendor", payload.vendorId, "Fournisseur"], ["project", payload.projectId, "Projet"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };
  await db.recurringExpense.create({
    data: {
      organizationId,
      nom: payload.nom.trim(),
      compteId: payload.compteId,
      montant: payload.montant,
      taxCodeId: payload.taxCodeId || null,
      compteBanqueId: payload.compteBanqueId,
      vendorId: payload.vendorId || null,
      projectId: payload.projectId || null,
      frequence: payload.frequence,
      prochaineDate: jourComptable(payload.prochaineDate),
    },
  });
  revalidatePath("/comptabilite/recurrents");
  return { ok: true };
});

export const toggleRecurring = action({ nom: "comptabilite.recurrents.toggleRecurring", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, id: string): Promise<ActionResult> => {
  const db = prismaPourOrg(prisma, await getOrgId());
  const r = await db.recurringExpense.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "Introuvable." };
  await db.recurringExpense.update({ where: { id }, data: { actif: !r.actif } });
  revalidatePath("/comptabilite/recurrents");
  return { ok: true };
});

/**
 * Génère + comptabilise toutes les dépenses récurrentes échues (idempotent). L2B-25 : une transaction par récurrence ;
 * une récurrence en erreur est listée dans le message et n'empêche plus les autres d'être générées.
 */
export const generateRecurringNow = action({ nom: "comptabilite.recurrents.generateRecurringNow", roles: rolesPour("comptabilite.ecriture") }, () => async (user): Promise<ActionResult> => {
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const asOf = new Date();
  const dues = await db.recurringExpense.findMany({
    where: { actif: true, prochaineDate: { lte: asOf } },
    orderBy: { prochaineDate: "asc" },
    select: { id: true, nom: true },
  });
  let generees = 0;
  const erreurs: string[] = [];
  for (const r of dues) {
    try {
      generees += (await db.$transaction((tx) => genererRecurrenceDueTx(tx, r.id, asOf, { createdById: user.id, organizationId }))).length;
    } catch (e) {
      if (!(e instanceof PostingError)) journal.error(`[recurrents] génération de « ${r.nom} » en échec`, e);
      erreurs.push(`${r.nom} : ${e instanceof PostingError ? e.message : "erreur inattendue"}`);
    }
  }
  revalidatePath("/comptabilite/recurrents");
  revalidatePath("/comptabilite/depenses");
  if (erreurs.length && generees === 0) return { ok: false, error: `Rien n'a été généré. ${erreurs.join(" · ")}` };
  return {
    ok: true,
    message: (generees === 0 ? "Aucune dépense échue — tout est à jour." : `${generees} dépense(s) générée(s) et comptabilisée(s).`) +
      (erreurs.length ? ` Non générées (${erreurs.length}) : ${erreurs.join(" · ")}` : ""),
  };
});

// ── Immobilisations ──────────────────────────────────────────────────────────

export interface AssetPayload {
  nom: string;
  categorie?: string | null;
  coutAcquisition: number;
  dateAcquisition: string; // YYYY-MM-DD
  methodeAmortissement: MethodeAmortissement;
  tauxOuDuree: number; // années (linéaire) ou taux annuel (dégressif, ex. 0.30)
  valeurResiduelle: number;
  compteActifId: string;
  compteAmortCumuleId: string;
  compteDotationId: string;
}

export const createAsset = action({ nom: "comptabilite.recurrents.createAsset", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, payload: AssetPayload): Promise<ActionResult> => {
  if (!payload.nom.trim()) return { ok: false, error: "Le nom est requis." };
  if (!(payload.coutAcquisition > 0)) return { ok: false, error: "Coût d'acquisition invalide." };
  if (!(payload.tauxOuDuree > 0)) return { ok: false, error: "Durée (années) ou taux requis." };
  if (!payload.compteActifId || !payload.compteAmortCumuleId || !payload.compteDotationId) {
    return { ok: false, error: "Les trois comptes (actif, amort. cumulé, dotation) sont requis." };
  }
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  // Audit 2e organisation (E1) : les trois comptes doivent exister dans l'organisation.
  const introuvable = await premierIntrouvable(db, [
    ["account", payload.compteActifId, "Compte d'actif"], ["account", payload.compteAmortCumuleId, "Compte d'amortissement cumulé"], ["account", payload.compteDotationId, "Compte de dotation"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };
  await db.fixedAsset.create({
    data: {
      organizationId,
      nom: payload.nom.trim(),
      categorie: payload.categorie?.trim() || null,
      coutAcquisition: payload.coutAcquisition,
      dateAcquisition: jourComptable(payload.dateAcquisition),
      methodeAmortissement: payload.methodeAmortissement,
      tauxOuDuree: payload.tauxOuDuree,
      valeurResiduelle: payload.valeurResiduelle || 0,
      compteActifId: payload.compteActifId,
      compteAmortCumuleId: payload.compteAmortCumuleId,
      compteDotationId: payload.compteDotationId,
    },
  });
  revalidatePath("/comptabilite/recurrents");
  return { ok: true };
});

export const toggleAsset = action({ nom: "comptabilite.recurrents.toggleAsset", roles: rolesPour("comptabilite.ecriture") }, () => async (_user, id: string): Promise<ActionResult> => {
  const db = prismaPourOrg(prisma, await getOrgId());
  const a = await db.fixedAsset.findUnique({ where: { id } });
  if (!a) return { ok: false, error: "Introuvable." };
  await db.fixedAsset.update({ where: { id }, data: { actif: !a.actif } });
  revalidatePath("/comptabilite/recurrents");
  return { ok: true };
});

/**
 * Poste la dotation d'amortissement d'un mois (YYYY-MM) pour toutes les
 * immobilisations actives (ou une seule). Idempotent par (actif, mois).
 */
export const postAmortissementMois = action({ nom: "comptabilite.recurrents.postAmortissementMois", roles: rolesPour("comptabilite.ecriture") }, () => async (user, mois: string, assetId?: string): Promise<ActionResult> => {
  const m = /^(\d{4})-(\d{2})$/.exec(mois);
  if (!m) return { ok: false, error: "Mois invalide (AAAA-MM)." };
  // Dernier jour du mois : la dotation est datée en fin de période.
  const periode = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0, 12));
  const db = prismaPourOrg(prisma, await getOrgId());

  const assets = assetId
    ? await db.fixedAsset.findMany({ where: { id: assetId } })
    : await db.fixedAsset.findMany({ where: { actif: true } });
  if (assets.length === 0) return { ok: false, error: "Aucune immobilisation active." };

  let postes = 0;
  const sautes: string[] = [];
  for (const a of assets) {
    try {
      await db.$transaction((tx) => postAmortissementTx(tx, a.id, periode, { createdById: user.id }));
      postes++;
    } catch (e) {
      if (e instanceof PostingError) sautes.push(`${a.nom} : ${e.message}`);
      else throw e;
    }
  }
  revalidatePath("/comptabilite/recurrents");
  return {
    ok: true,
    message: `${postes} dotation(s) comptabilisée(s) pour ${mois}.` +
      (sautes.length ? ` Ignorées : ${sautes.join(" · ")}` : ""),
  };
});

// ── Coût de main-d'œuvre ─────────────────────────────────────────────────────

/**
 * Comptabilise le coût de M.O. (Dr 5050 par projet / Cr 2150) pour tous les
 * pointages APPROUVÉS et terminés de la période. Idempotent par pointage.
 */
export const postLaborPeriode = action({ nom: "comptabilite.recurrents.postLaborPeriode", roles: rolesPour("comptabilite.ecriture") }, () => async (user, fromStr: string, toStr: string): Promise<ActionResult> => {
  // Pointages = INSTANTS : bornes en heure de Québec (un quart du 30 à 21 h est du 30, comme sa date d'écriture).
  const jourOk = (j: string) => /^\d{4}-\d{2}-\d{2}$/.test(j ?? "");
  const from = jourOk(fromStr) ? debutJourQuebec(fromStr) : new Date(NaN);
  const to = jourOk(toStr) ? new Date(finJourQuebec(toStr).getTime() - 1) : new Date(NaN);
  if (isNaN(from.getTime()) || isNaN(to.getTime()) || from > to) {
    return { ok: false, error: "Période invalide." };
  }
  const db = prismaPourOrg(prisma, await getOrgId());

  const entries = await prismaPourOrg(prisma, await getOrgId()).timeClockEntry.findMany({
    where: {
      approved: true,
      clockOut: { not: null },
      heuresTravaillees: { not: null },
      clockIn: { gte: from, lte: to },
    },
    select: { id: true },
  });
  if (entries.length === 0) return { ok: true, message: "Aucun pointage approuvé dans cette période." };

  // Déjà comptabilisés → on les compte comme « à jour » (postEntryTx est
  // idempotent de toute façon, mais on veut un décompte honnête).
  const deja = new Set(
    (await db.journalEntry.findMany({
      where: { sourceType: "MAIN_OEUVRE", sourceId: { in: entries.map((e) => e.id) }, reversalOfId: null, reversedBy: null }, // contrepassée (pointage corrigé) = à recomptabiliser
      select: { sourceId: true },
    })).map((j) => j.sourceId as string),
  );

  let postes = 0;
  const erreurs: string[] = [];
  for (const e of entries) {
    if (deja.has(e.id)) continue;
    try {
      await db.$transaction((tx) => postLaborTx(tx, e.id, { createdById: user.id }));
      postes++;
    } catch (err) {
      if (err instanceof PostingError) erreurs.push(err.message);
      else throw err;
    }
  }
  revalidatePath("/comptabilite/recurrents");
  return {
    ok: true,
    message: `${postes} pointage(s) comptabilisé(s), ${deja.size} déjà à jour` +
      (erreurs.length ? `, ${erreurs.length} en erreur (${erreurs[0]}…)` : "") + ".",
  };
});
