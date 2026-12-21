"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.7, T2.13, T3.7) — actions des réglages du porte-à-porte (onglet
 * Réglages → Porte-à-porte, ADMIN) : taux par défaut et par vendeur, estimateurs, aide-mémoire, durées de purge, villes.
 * Villes (ReglementMunicipal = table de la PLATEFORME, commune à toutes les entreprises) : SUPERADMIN, ou ADMIN de
 * l'organisation opératrice seulement — une autre entreprise ne peut pas ouvrir une ville pour tout le monde.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOperateurSession } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { AccesRefuse } from "@/lib/securite/permissions";
import { CLES_DUREE_PURGE, ecrireReglagesPap, type CleDureePurge } from "@/lib/pap/reglages";
import { modifierProfilVendeur } from "@/lib/pap/vendeurs";
import { ajouterVille, bloquerVille, confirmerVille, modifierVille, type VilleEntree } from "@/lib/pap/villes";

export interface EntreeReglagesPap {
  /** Taux par défaut, EN POURCENT (5 = 5 %). */
  tauxPourcent?: number;
  estimateurs?: string[];
  aideMemoire?: string;
  purge?: Partial<Record<CleDureePurge, number>>;
}

const CHEMIN = "/reglages/porte-a-porte";

export const enregistrerReglagesPap = action({ nom: "pap.reglages.enregistrer", roles: ["ADMIN"] }, () => async (user, e: EntreeReglagesPap) => {
  const orgId = await getOrgId();
  if (e.tauxPourcent !== undefined && !(Number.isFinite(e.tauxPourcent) && e.tauxPourcent >= 0 && e.tauxPourcent <= 100)) return { ok: false, error: "Taux invalide (0 à 100 %)." };
  const purge: Partial<Record<CleDureePurge, number>> = {};
  for (const c of CLES_DUREE_PURGE) if (e.purge?.[c] !== undefined) purge[c] = Math.round(Number(e.purge[c]));
  await ecrireReglagesPap(orgId, {
    ...(e.tauxPourcent !== undefined ? { taux: Math.round(e.tauxPourcent * 10_000) / 1_000_000 } : {}),
    ...(e.estimateurs ? { estimateurs: e.estimateurs.filter((x) => typeof x === "string") } : {}),
    ...(e.aideMemoire !== undefined ? { aideMemoire: String(e.aideMemoire) } : {}),
    ...(Object.keys(purge).length ? { purge: purge as Record<CleDureePurge, number> } : {}),
  });
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Réglages du porte-à-porte modifiés${e.tauxPourcent !== undefined ? ` (taux par défaut ${e.tauxPourcent} %)` : ""}` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

/** Taux propre d'un vendeur, EN POURCENT ; null = taux de l'entreprise. */
export const enregistrerTauxVendeur = action({ nom: "pap.vendeurs.taux", roles: ["ADMIN"] }, () => async (user, vendeurId: string, tauxPourcent: number | null) => {
  if (tauxPourcent !== null && !(Number.isFinite(tauxPourcent) && tauxPourcent >= 0 && tauxPourcent <= 100)) return { ok: false, error: "Taux invalide (0 à 100 %)." };
  const orgId = await getOrgId();
  const r = await modifierProfilVendeur(orgId, vendeurId, { tauxCommission: tauxPourcent === null ? null : Math.round(tauxPourcent * 10_000) / 1_000_000 });
  if (!r.ok) return r;
  await recordAudit({ entityType: "USER", entityId: vendeurId, action: "UPDATE", user, summary: `Taux de commission porte-à-porte : ${tauxPourcent === null ? "taux de l'entreprise" : `${tauxPourcent} %`}` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

function exigerDroitVilles(user: { role: string; orgId?: string }): void {
  if (user.role === "SUPERADMIN") return;
  if (user.role === "ADMIN" && estOperateurSession(user)) return;
  throw new AccesRefuse("Les règles des villes sont communes à la plateforme : seul l'administrateur de l'opératrice peut les modifier.");
}

export const confirmerVillePap = action({ nom: "pap.villes.confirmer", roles: ["ADMIN"] }, () => async (user, code: string) => {
  exigerDroitVilles(user);
  const r = await confirmerVille(code, user.id);
  if (!r.ok) return r;
  await recordAudit({ entityType: "ORGANISATION", entityId: code, action: "UPDATE", user, summary: `Porte-à-porte : règles de sollicitation de ${r.ville} CONFIRMÉES (ville ouverte aux vendeurs)` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

export const bloquerVillePap = action({ nom: "pap.villes.bloquer", roles: ["ADMIN"] }, () => async (user, code: string) => {
  exigerDroitVilles(user);
  if (!(await bloquerVille(code))) return { ok: false, error: "Ville inconnue." };
  await recordAudit({ entityType: "ORGANISATION", entityId: code, action: "UPDATE", user, summary: `Porte-à-porte : ville ${code} remise « à vérifier » (bloquée)` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

export const modifierVillePap = action({ nom: "pap.villes.modifier", roles: ["ADMIN"] }, () => async (user, code: string, e: VilleEntree) => {
  exigerDroitVilles(user);
  const r = await modifierVille(code, e);
  if (!r.ok) return r;
  await recordAudit({ entityType: "ORGANISATION", entityId: code, action: "UPDATE", user, summary: `Porte-à-porte : règles de la ville ${code} modifiées (à reconfirmer)` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

export const ajouterVillePap = action({ nom: "pap.villes.ajouter", roles: ["ADMIN"] }, () => async (user, code: string, ville: string) => {
  exigerDroitVilles(user);
  const r = await ajouterVille(String(code ?? "").trim(), String(ville ?? ""));
  if (!r.ok) return r;
  await recordAudit({ entityType: "ORGANISATION", entityId: code, action: "CREATE", user, summary: `Porte-à-porte : ville ${ville} (${code}) ajoutée, « à vérifier »` });
  revalidatePath(CHEMIN);
  return { ok: true };
});
