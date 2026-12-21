"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import {
  ErreurFabricant, installerFabricant, modifierFabricant, modifierModule, modifierRefFini,
  type PatchFabricant, type PatchModule,
} from "@/lib/fabricants/serveur";
import type { RefFiniMilmonde } from "@/lib/fabricants/milmonde/traduire";
import { preparerDemandeFabricant, type OptionsPreparation } from "@/lib/fabricants/demande";
import { imagePourMcp } from "@/lib/rendus/voir";

const erreur = (e: unknown): ResultatAction => {
  if (e instanceof ErreurFabricant) return { ok: false, error: e.message };
  throw e;
};

/** Installe (ou complète) un fabricant d'armoires : fiche fournisseur, profil, catalogue (lignes manquantes seulement). */
export const installerFabricantAction = action({ nom: "fournisseurs.fabricantInstaller", roles: ["ADMIN", "OFFICE"] }, () => async (user, cle: string) => {
  try {
    const r = await installerFabricant(String(cle));
    await recordAudit({ entityType: "FOURNISSEUR", entityId: r.vendorId, action: r.dejaInstalle ? "UPDATE" : "CREATE", user, summary: `Fabricant ${cle} : ${r.modulesAjoutes} modules et ${r.accessoiresAjoutes} accessoires ajoutés au catalogue` });
    revalidatePath("/fournisseurs/fabricants");
    return { ok: true as const, ...r };
  } catch (e) {
    return erreur(e);
  }
});

/** Corrige une ligne du catalogue d'un fabricant (plages, nom, notes) et / ou la marque validée contre le spec book. */
export const modifierModuleFabricantAction = action({ nom: "fournisseurs.fabricantModuleModifier", roles: ["ADMIN", "OFFICE"] }, () => async (_user, cle: string, code: string, patch: PatchModule) => {
  try {
    const ligne = await modifierModule(String(cle), String(code), patch ?? {});
    revalidatePath("/fournisseurs/fabricants");
    return { ok: true as const, module: ligne };
  } catch (e) {
    return erreur(e);
  }
});

/** En-tête par défaut, livraison, courriel de soumission, correspondance d'un fabricant. */
export const modifierFabricantAction = action({ nom: "fournisseurs.fabricantModifier", roles: ["ADMIN", "OFFICE"] }, () => async (user, cle: string, patch: PatchFabricant) => {
  try {
    const fabricant = await modifierFabricant(String(cle), patch ?? {});
    await recordAudit({ entityType: "FOURNISSEUR", entityId: fabricant.id, action: "UPDATE", user, summary: `Fabricant ${cle} : réglages modifiés` });
    revalidatePath("/fournisseurs/fabricants");
    return { ok: true as const, fabricant };
  } catch (e) {
    return erreur(e);
  }
});

/** Traduction d'un fini d'armoires pour un fabricant (modèle de porte, matériau, couleur, lustre) ; null l'efface. */
export const modifierRefFiniAction = action({ nom: "fournisseurs.fabricantFiniRef", roles: ["ADMIN", "OFFICE"] }, () => async (_user, finiCle: string, cleFabricant: string, ref: RefFiniMilmonde | null) => {
  try {
    const fini = await modifierRefFini(String(finiCle), String(cleFabricant), ref);
    revalidatePath("/fournisseurs/fabricants");
    return { ok: true as const, fini };
  } catch (e) {
    return erreur(e);
  }
});

/**
 * Prépare (ou refait) la demande de soumission au fabricant d'un configurateur : traduction, plans et élévations (PDF),
 * page de présentation remplie (xlsx), pièces au dossier « Fabricants d'armoires ». RIEN n'est envoyé.
 */
export const preparerDemandeFabricantAction = action({ nom: "fournisseurs.fabricantPreparer", roles: ["ADMIN", "OFFICE"] }, () => async (user, configurateurId: string, cle: string, options: OptionsPreparation = {}, images: number = 0) => {
  try {
    const { pages, ...base } = await preparerDemandeFabricant(String(configurateurId), String(cle), options ?? {});
    const n = Math.max(0, Math.min(6, Number(images) || 0));
    // `_images` : rendues en vraies images MCP (lib/mcp/images.ts), pas en texte
    const r = { ...base, _images: n ? await Promise.all(pages.slice(0, n).map((x) => imagePourMcp(x.png, x.titre))) : [] };
    await recordAudit({ entityType: "FOURNISSEUR", entityId: r.demandeId, action: "UPDATE", user, summary: `Demande ${r.reference} préparée pour le fabricant (${r.statut})` });
    revalidatePath("/fournisseurs/fabricants");
    return { ok: true as const, ...r };
  } catch (e) {
    return erreur(e);
  }
});
