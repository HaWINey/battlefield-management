"use server";

/**
 * Registre de santé-sécurité, côté bureau (étape d, 2026-12-11) : suivi CNESST et enquêtes internes (responsables
 * seulement). Aucune suppression. Pilotables par le MCP : lib/mcp/pont/modules/sst.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { cocherSuivi } from "@/lib/sst/registre";
import { creerEnquete, modifierEnquete, signerEnquete, type ModifEnquete } from "@/lib/sst/enquete";
import { refusOu } from "@/lib/sst/serveur";

/** Coche (date AAAA-MM-JJ) ou décoche (null) un point de la liste de suivi CNESST d'une entrée. */
export const sstSuiviCocher = action({ nom: "sst.suiviCocher", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, cle: string, date: string | null) => {
  try {
    await cocherSuivi(user, id, String(cle ?? ""), date ? String(date) : null);
    revalidatePath(`/sante-securite/registre/${id}`);
    return { ok: true, id };
  } catch (e) {
    return refusOu(e);
  }
});

/** Ouvre une enquête interne sur une entrée du registre ou un accident de véhicule. */
export const sstEnqueteCreer = action({ nom: "sst.enqueteCreer", roles: ["ADMIN", "OFFICE"] }, () => async (user, cible: { registreId?: string | null; accidentId?: string | null }) => {
  try {
    const id = await creerEnquete(user, cible ?? {});
    revalidatePath("/sante-securite/enquetes");
    return { ok: true, id };
  } catch (e) {
    return refusOu(e);
  }
});

/** Faits, causes et correctifs (chaque correctif = un Todo assigné avec son échéance). */
export const sstEnqueteModifier = action({ nom: "sst.enqueteModifier", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, modif: ModifEnquete) => {
  try {
    await modifierEnquete(user, id, modif ?? {});
    revalidatePath(`/sante-securite/enquetes/${id}`);
    revalidatePath("/sante-securite");
    return { ok: true, id };
  } catch (e) {
    return refusOu(e);
  }
});

/** Signature de l'enquêteur (fige faits et causes). */
export const sstEnqueteSigner = action({ nom: "sst.enqueteSigner", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, nom: string, image: string) => {
  try {
    await signerEnquete(user, id, String(nom ?? ""), String(image ?? ""));
    revalidatePath(`/sante-securite/enquetes/${id}`);
    return { ok: true, id };
  } catch (e) {
    return refusOu(e);
  }
});
