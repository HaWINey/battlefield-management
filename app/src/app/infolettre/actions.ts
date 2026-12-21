"use server";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { verifier, TYPES_ABONNES, type TypeAbonne } from "@/lib/infolettre/liens";
import { bloquer, debloquer } from "@/lib/infolettre/etat";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { resultatIndisponible } from "@/lib/organisation/statut";

type Resultat = { ok: boolean; error?: string };

/** « Bloquer l'envoi » (L'admin, lien du courriel d'aperçu) : le numéro ne partira pas. */
async function _bloquerInfolettre(id: string, sig: string): Promise<Resultat> {
  if (!verifier(`bloquer:${id}`, sig)) return { ok: false, error: "Lien invalide." };
  return bloquer(id, "bloquée par l'admin");
}

/** Débloquer (seulement si aucun contrôle automatique n'a échoué). */
async function _debloquerInfolettre(id: string, sig: string): Promise<Resultat> {
  if (!verifier(`bloquer:${id}`, sig)) return { ok: false, error: "Lien invalide." };
  return debloquer(id);
}

/** Désabonnement de l'infolettre seulement (LCAP). Sans session : organisation de la fiche désabonnée. */
export async function desabonnerInfolettre(type: string, id: string, sig: string): Promise<Resultat> {
  const table = type === "client" ? "Client" : type === "partenaire" ? "Referrer" : "SousTraitant";
  return dansOrgDeLigne(table, "id", id, () => desabonner(type, id, sig), resultatIndisponible);
}

async function desabonner(type: string, id: string, sig: string): Promise<Resultat> {
  if (!TYPES_ABONNES.includes(type as TypeAbonne) || !verifier(`desabonner:${type}:${id}`, sig)) return { ok: false, error: "Lien invalide." };
  const data = { infolettreOptOut: true, infolettreOptOutAt: new Date() };
  const where = { id, infolettreOptOut: false };
  if (type === "client") await (await prismaOrg()).db.client.updateMany({ where, data });
  else if (type === "partenaire") await (await prismaOrg()).db.referrer.updateMany({ where, data });
  else await (await prismaOrg()).db.sousTraitant.updateMany({ where, data });
  journal.info(`[infolettre] désabonnement ${type} ${id}`);
  return { ok: true };
}

export async function bloquerInfolettre(a0: Parameters<typeof _bloquerInfolettre>[0], a1: Parameters<typeof _bloquerInfolettre>[1]): Promise<Resultat> {
  return dansOrgDeLigne("Infolettre", "id", a0, () => _bloquerInfolettre(a0, a1), resultatIndisponible);
}

export async function debloquerInfolettre(a0: Parameters<typeof _debloquerInfolettre>[0], a1: Parameters<typeof _debloquerInfolettre>[1]): Promise<Resultat> {
  return dansOrgDeLigne("Infolettre", "id", a0, () => _debloquerInfolettre(a0, a1), resultatIndisponible);
}
