"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { rolesPour } from "@/lib/securite/permissions";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { PostingError } from "@/lib/accounting/posting";
import {
  contrepasserOperation as contrepasserOperationCore,
  enregistrerEcritureManuelle,
  enregistrerPaiementCarte,
  enregistrerRemiseTaxes,
  enregistrerTransfert,
  montantsRemiseDuGrandLivre,
  type ContexteOperation,
  type LigneManuelle,
  type OperationEnregistree,
} from "@/lib/accounting/operations";

/**
 * Opérations du grand livre (lot 6, L6-08) : ÉCRITURES DE LIVRES SEULEMENT — aucun paiement ni virement n'est émis.
 * Banque privée : `accesBanqueCourant()` de l'utilisateur est passé au cœur (lib/accounting/operations.ts), qui refuse
 * toute ligne sur le compte GL d'un compte bancaire sans cet accès.
 */

export interface ResultatOperation {
  ok: boolean;
  error?: string;
  id?: string;
  numero?: string;
  net?: number;
}

const ROLES = rolesPour("comptabilite.ecriture");

/** Pas « async » au premier niveau d'un fichier "use server" (sinon Next l'exposerait comme action). */
function executer(userId: string, f: (ctx: ContexteOperation) => Promise<OperationEnregistree>): Promise<ResultatOperation> {
  return (async () => {
    try {
      const ctx: ContexteOperation = { createdById: userId, accesBanque: await accesBanqueCourant(), organizationId: await getOrgId() };
      const r = await f(ctx);
      revalidatePath("/comptabilite/journal");
      revalidatePath("/comptabilite/taxes");
      revalidatePath("/comptabilite");
      return { ok: true, id: r.id, numero: r.numero, ...(r.net !== undefined ? { net: r.net } : {}) };
    } catch (e) {
      if (e instanceof PostingError) return { ok: false, error: e.message };
      throw e;
    }
  })();
}

export interface PayloadRemise {
  periode: string; // « 2026-T3 »
  date?: string | null;
  banqueId: string;
  /** Montants du trimestre ; absent = tiré du grand livre (comme la page TPS/TVQ). */
  tpsPercue?: number | null;
  cti?: number | null;
  tvqPercue?: number | null;
  rti?: number | null;
  description?: string | null;
}

export const remiseTaxes = action({ nom: "comptabilite.remiseTaxes", roles: ROLES }, () => async (user, p: PayloadRemise): Promise<ResultatOperation> =>
  executer(user.id, async (ctx) => {
    const manque = [p.tpsPercue, p.cti, p.tvqPercue, p.rti].some((v) => v === undefined || v === null);
    const gl = manque ? await montantsRemiseDuGrandLivre(prismaPourOrg(prisma, ctx.organizationId!), p.periode, ctx.organizationId) : null;
    const val = (v: number | null | undefined, defaut: number | undefined) => (v === undefined || v === null ? defaut ?? 0 : v);
    return enregistrerRemiseTaxes(prisma, {
      periode: p.periode,
      date: p.date,
      banqueId: p.banqueId,
      description: p.description,
      montants: { tpsPercue: val(p.tpsPercue, gl?.tpsPercue), cti: val(p.cti, gl?.cti), tvqPercue: val(p.tvqPercue, gl?.tvqPercue), rti: val(p.rti, gl?.rti) },
    }, ctx);
  }));

export interface PayloadTransfert {
  date?: string | null;
  sourceId: string;
  destinationId: string;
  montant: number;
  description?: string | null;
}

export const transfertComptes = action({ nom: "comptabilite.transfertComptes", roles: ROLES }, () => async (user, p: PayloadTransfert): Promise<ResultatOperation> =>
  executer(user.id, (ctx) => enregistrerTransfert(prisma, p, ctx)));

export interface PayloadPaiementCarte {
  date?: string | null;
  carteId: string;
  banqueId: string;
  montant: number;
  description?: string | null;
}

export const paiementCarte = action({ nom: "comptabilite.paiementCarte", roles: ROLES }, () => async (user, p: PayloadPaiementCarte): Promise<ResultatOperation> =>
  executer(user.id, (ctx) => enregistrerPaiementCarte(prisma, p, ctx)));

export interface PayloadEcriture {
  date?: string | null;
  description: string;
  lignes: LigneManuelle[];
}

export const ecritureManuelle = action({ nom: "comptabilite.ecritureManuelle", roles: ROLES }, () => async (user, p: PayloadEcriture): Promise<ResultatOperation> =>
  executer(user.id, (ctx) => enregistrerEcritureManuelle(prisma, p, ctx)));

export const contrepasserOperation = action({ nom: "comptabilite.contrepasserOperation", roles: ROLES }, () => async (user, entryId: string, motif?: string | null): Promise<ResultatOperation> =>
  executer(user.id, (ctx) => contrepasserOperationCore(prisma, { entryId, motif }, ctx)));
