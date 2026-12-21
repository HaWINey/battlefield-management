"use server";
/**
 * Scanner de factures — prix des matériaux depuis une facture enregistrée (lib/scan/prix-materiaux.ts).
 * Lecture : propositions (ligne de la facture → matériau du catalogue, correspondance sûre seulement).
 * Écriture : VendorPrice FACTURE (rang 1) des matériaux cochés, au prix lu sur la facture. Prix INTERNES (coût) :
 * jamais montrés au client ; rien n'est écrit sans ce clic.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { journal } from "@/lib/journal";
import { enregistrerPrix, proposerPrix, sourceFacture, type ChoixPrix, type PrixPropose, type RefFacture } from "@/lib/scan/prix-materiaux";

export interface ResultatPrixProposes {
  ok: boolean;
  error?: string;
  fournisseur?: string;
  date?: string;
  propositions: PrixPropose[];
}

/** Prix des matériaux à mettre à jour d'après les lignes de la facture (lecture seulement). */
export const prixProposes = action({ nom: "scanner.prixProposes", roles: "finance" }, () => async (_user, ref: RefFacture): Promise<ResultatPrixProposes> => {
  await exigerFonctionActive("ia_ocr_documents");
  const { db } = await prismaOrg();
  const src = await sourceFacture(db, ref);
  if (!src.ok) return { ok: false, error: src.error, propositions: [] };
  const propositions = await proposerPrix(db, { vendorId: src.s.vendorId, date: src.s.date, lignes: src.s.lignes });
  return { ok: true, fournisseur: src.s.fournisseur, date: src.s.date, propositions };
});

/**
 * Met à jour les prix des matériaux cochés (VendorPrice FACTURE, rang 1, daté de la facture). Seuls les matériaux
 * PROPOSÉS pour cette facture sont acceptés, au prix LU sur la facture (le prix envoyé n'est pas repris : rien de deviné).
 */
export const prixDepuisRecu = action({ nom: "scanner.prixDepuisRecu", roles: "finance" }, () => async (
  user,
  ref: RefFacture,
  choix: { materialId: string; prixUnitaire?: number }[],
): Promise<{ ok: boolean; error?: string; ecrits?: number; sautes?: number; refuses?: string[] }> => {
  await exigerFonctionActive("ia_ocr_documents");
  if (!Array.isArray(choix) || choix.length === 0) return { ok: false, error: "Cochez au moins un matériau." };
  const { db, orgId } = await prismaOrg();
  const src = await sourceFacture(db, ref);
  if (!src.ok) return { ok: false, error: src.error };
  const s = src.s;
  const propositions = await proposerPrix(db, { vendorId: s.vendorId, date: s.date, lignes: s.lignes });
  const parId = new Map(propositions.map((p) => [p.materialId, p]));
  const retenus: ChoixPrix[] = [];
  const refuses: string[] = [];
  for (const c of choix) {
    const p = c && typeof c.materialId === "string" ? parId.get(c.materialId) : undefined;
    if (!p) {
      refuses.push(String(c?.materialId ?? "?"));
      continue;
    }
    retenus.push({ materialId: p.materialId, prixUnitaire: p.prixUnitaire, ligne: p.ligne });
  }
  if (!retenus.length) return { ok: false, error: "Aucun des matériaux choisis ne correspond à une ligne de cette facture.", refuses };
  let r: { ecrits: number; sautes: number };
  try {
    r = await db.$transaction((tx) => enregistrerPrix(tx, { organizationId: orgId, vendorId: s.vendorId, date: s.date, choix: retenus, refPiece: s.refPiece }));
  } catch (e) {
    journal.warn(`[scan] prix des matériaux non enregistrés (${s.numero})`, e);
    return { ok: false, error: `Prix non enregistrés : ${(e as Error).message}` };
  }
  if (r.ecrits > 0) {
    const noms = retenus.map((x) => parId.get(x.materialId)!.materialNom).join(", ");
    await recordAudit({ entityType: "FOURNISSEUR", entityId: s.vendorId, action: "UPDATE", user, summary: `Prix de matériaux mis à jour depuis ${s.numero} (${s.fournisseur}) : ${noms}`.slice(0, 500) });
    revalidatePath("/estimations/bibliotheque");
  }
  return { ok: true, ecrits: r.ecrits, sautes: r.sautes, refuses };
});
