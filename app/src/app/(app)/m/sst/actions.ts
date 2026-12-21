"use server";

/**
 * Registre de santé-sécurité, côté employé (étape d, 2026-12-11). Règles dans lib/sst/registre.ts (serveur) :
 * aucune suppression, entrée signée figée (correction = note datée), le travailleur ne voit que ses entrées.
 * Pilotables par le MCP : lib/mcp/pont/modules/sst.ts.
 */
import { revalidatePath } from "next/cache";
import type { Role } from "@prisma/client";
import { action } from "@/server/action";
import { ajouterNote, alerterAccidentGrave, creerEntree, modifierEntree, normaliserEntree, signerEntree } from "@/lib/sst/registre";
import { ipRequete, refusOu } from "@/lib/sst/serveur";

/** Tout employé du CRM (sous-traitants et vendeurs porte-à-porte exclus). */
const MEMBRES: Role[] = ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE"];

const rafraichir = (id?: string) => {
  revalidatePath("/m/sst");
  revalidatePath("/sante-securite");
  if (id) {
    revalidatePath(`/m/sst/${id}`);
    revalidatePath(`/sante-securite/registre/${id}`);
  }
};

/** Inscrit un événement (accident, incident, malaise) ; avise les responsables par un texte sans détail. */
export const sstDeclarer = action({ nom: "sst.declarer", roles: MEMBRES }, () => async (user, champs: Record<string, unknown>, alerteGraveDejaEnvoyee: boolean = false) => {
  const n = normaliserEntree(champs ?? {}, user);
  if (!n.ok) return { ok: false, error: n.error };
  try {
    const r = await creerEntree(user, n.data, { alerteGraveDejaEnvoyee });
    rafraichir(r.id);
    return { ok: true, id: r.id, numero: r.numero, grave: r.grave };
  } catch (e) {
    return refusOu(e);
  }
});

/** Modifie une entrée NON signée (refus après signature : ajouter une note). */
export const sstModifier = action({ nom: "sst.modifier", roles: MEMBRES }, () => async (user, id: string, champs: Record<string, unknown>) => {
  const n = normaliserEntree(champs ?? {}, user);
  if (!n.ok) return { ok: false, error: n.error };
  try {
    await modifierEntree(user, id, n.data);
    rafraichir(id);
    return { ok: true, id };
  } catch (e) {
    return refusOu(e);
  }
});

/** Signature du travailleur (nom + image PNG en data URL) : l'entrée ne se modifie plus ensuite. */
export const sstSigner = action({ nom: "sst.signer", roles: MEMBRES }, () => async (user, id: string, nom: string, image: string) => {
  try {
    await signerEntree(user, id, String(nom ?? ""), String(image ?? ""), ipRequete());
    rafraichir(id);
    return { ok: true, id };
  } catch (e) {
    return refusOu(e);
  }
});

/** Note de correction datée (seule correction possible d'une entrée signée). */
export const sstNoteAjouter = action({ nom: "sst.noteAjouter", roles: MEMBRES }, () => async (user, id: string, texte: string) => {
  try {
    const noteId = await ajouterNote(user, id, String(texte ?? ""));
    rafraichir(id);
    return { ok: true, id: noteId };
  } catch (e) {
    return refusOu(e);
  }
});

/** Alerte immédiate aux administrateurs dès qu'une case d'accident grave est cochée (texte sans détail). */
export const sstAlerteGrave = action({ nom: "sst.alerteGrave", roles: MEMBRES }, () => async (user, casGraves: string[]) => {
  const envoyee = await alerterAccidentGrave(user, Array.isArray(casGraves) ? casGraves : []);
  return envoyee ? { ok: true } : { ok: false, error: "Aucun cas d'accident grave coché." };
});
