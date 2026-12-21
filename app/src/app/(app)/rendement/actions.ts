"use server";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";
import { validerDepense, type EntreeDepense } from "@/lib/rendement/depenses";

/**
 * L7-08 — Dépenses marketing saisies à la main (page Rendement, onglet Sources ; MCP rendement.depense*). Elles comptent
 * dans le coût de leur source. Ce n'est PAS une écriture comptable : rien n'est écrit dans la comptabilité.
 */
const ROLES = ["SUPERADMIN", "ADMIN", "OFFICE"] as const;
const jourDate = (jour: string) => new Date(`${jour}T00:00:00Z`);

export const depenseAjouter = action({ nom: "rendement.depenseAjouter", roles: [...ROLES] }, () => async (user, entree: EntreeDepense) => {
  await exigerFonctionActive("site_web"); // module 13 R6 (comme la page /rendement)
  const v = validerDepense(entree ?? {}, aujourdhuiQuebec());
  if (!v.ok) return { ok: false, error: v.error };
  const { db, orgId } = await prismaOrg();
  const d = await db.depenseMarketing.create({
    data: { organizationId: orgId, source: v.depense.source, montant: new Prisma.Decimal(v.depense.montant), date: jourDate(v.depense.date), note: v.depense.note, creeParId: user.id },
    select: { id: true },
  });
  revalidatePath("/rendement");
  return { ok: true, id: d.id };
});

/** Modification partielle : les champs absents gardent leur valeur (relue puis fusionnée). */
export const depenseModifier = action({ nom: "rendement.depenseModifier", roles: [...ROLES] }, () => async (_user, id: string, entree: EntreeDepense) => {
  await exigerFonctionActive("site_web");
  if (typeof id !== "string" || !id.trim()) return { ok: false, error: "Dépense manquante." };
  const { db } = await prismaOrg();
  const avant = await db.depenseMarketing.findFirst({ where: { id: id.trim(), supprimeLe: null } });
  if (!avant) return { ok: false, error: "Dépense introuvable (peut-être déjà supprimée)." };
  const e = entree ?? {};
  const v = validerDepense(
    {
      source: e.source !== undefined ? e.source : avant.source,
      montant: e.montant !== undefined ? e.montant : Number(avant.montant),
      date: e.date !== undefined ? e.date : avant.date.toISOString().slice(0, 10),
      note: e.note !== undefined ? e.note : avant.note,
    },
    aujourdhuiQuebec(),
  );
  if (!v.ok) return { ok: false, error: v.error };
  await db.depenseMarketing.update({
    where: { id: avant.id },
    data: { source: v.depense.source, montant: new Prisma.Decimal(v.depense.montant), date: jourDate(v.depense.date), note: v.depense.note },
  });
  revalidatePath("/rendement");
  return { ok: true, id: avant.id };
});

/** Corbeille douce (`supprimeLe`) : la ligne reste en base, elle ne compte plus. */
export const depenseSupprimer = action({ nom: "rendement.depenseSupprimer", roles: [...ROLES] }, () => async (_user, id: string) => {
  await exigerFonctionActive("site_web");
  if (typeof id !== "string" || !id.trim()) return { ok: false, error: "Dépense manquante." };
  const { db } = await prismaOrg();
  const r = await db.depenseMarketing.updateMany({ where: { id: id.trim(), supprimeLe: null }, data: { supprimeLe: new Date() } });
  if (!r.count) return { ok: false, error: "Dépense introuvable (peut-être déjà supprimée)." };
  revalidatePath("/rendement");
  return { ok: true };
});
