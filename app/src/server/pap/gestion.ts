"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, T3.6, T3.7, §5, §7 règle 5) — actions de gestion du porte-à-porte
 * (ADMIN/OFFICE ; désactivation d'un vendeur : ADMIN). Préfixes : pap.territoires., pap.vendeurs., pap.commissions.,
 * pap.statuts. — jamais permis au vendeur (rôles explicites, et ACTIONS_CONNECTE_PAR_ROLE ne lui ouvre que pap.terrain.).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { ROLES_GESTION_PAP } from "@/lib/pap/acces";
import { assignerTerritoire, creerTerritoire, desactiverTerritoire, modifierTerritoire, validerTerritoire, type EntreeTerritoire } from "@/lib/pap/territoires";
import { desactiverVendeur, enregistrerPermis, modifierProfilVendeur, supprimerPermis, type PermisEntree, type ProfilVendeurEntree } from "@/lib/pap/vendeurs";
import { approuverCommission, calculerCommission, marquerCommissionPayee } from "@/lib/pap/commissions";

const CHEMIN = "/porte-a-porte";

/** Crée (id null) ou modifie un territoire → { ok, id, nbPortes }. */
export const enregistrerTerritoireAction = action({ nom: "pap.territoires.enregistrer", roles: ROLES_GESTION_PAP }, () => async (user, id: string | null, e: EntreeTerritoire) => {
  const invalide = validerTerritoire(e);
  if (invalide) return { ok: false, error: invalide };
  const orgId = await getOrgId();
  if (id) {
    const r = await modifierTerritoire(orgId, id, e);
    if (!r) return { ok: false, error: "Territoire introuvable." };
    revalidatePath(CHEMIN);
    return { ok: true, id, nbPortes: r.nbPortes };
  }
  const r = await creerTerritoire(orgId, e);
  await recordAudit({ entityType: "ORGANISATION", entityId: r.id, action: "CREATE", user, summary: `Porte-à-porte : territoire « ${e.nom} » créé (${r.nbPortes} portes)` });
  revalidatePath(CHEMIN);
  return { ok: true, id: r.id, nbPortes: r.nbPortes };
});

export const desactiverTerritoireAction = action({ nom: "pap.territoires.desactiver", roles: ROLES_GESTION_PAP }, () => async (_user, id: string) => {
  if (!(await desactiverTerritoire(await getOrgId(), id))) return { ok: false, error: "Territoire introuvable." };
  revalidatePath(CHEMIN);
  return { ok: true };
});

/** Remplace les vendeurs du territoire → { ok, vendeurs }. */
export const assignerTerritoireAction = action({ nom: "pap.territoires.assigner", roles: ROLES_GESTION_PAP }, () => async (_user, territoireId: string, vendeurIds: string[]) => {
  const r = await assignerTerritoire(await getOrgId(), territoireId, Array.isArray(vendeurIds) ? vendeurIds : []);
  if (!r.ok) return r;
  revalidatePath(CHEMIN);
  return { ok: true, vendeurs: r.vendeurs };
});

/** Profil du vendeur (taux en FRACTION, slug /v/<slug>, présentation, téléphone, photo). */
export const modifierProfilVendeurAction = action({ nom: "pap.vendeurs.profil", roles: ROLES_GESTION_PAP }, () => async (user, vendeurId: string, m: ProfilVendeurEntree) => {
  const r = await modifierProfilVendeur(await getOrgId(), vendeurId, m);
  if (!r.ok) return r;
  await recordAudit({ entityType: "USER", entityId: vendeurId, action: "UPDATE", user, summary: "Porte-à-porte : profil du vendeur modifié" });
  revalidatePath(CHEMIN);
  return { ok: true };
});

/** Permis de sollicitation d'un vendeur (id null = nouveau) → { ok, id }. */
export const enregistrerPermisAction = action({ nom: "pap.vendeurs.permis", roles: ROLES_GESTION_PAP }, () => async (user, e: PermisEntree, id: string | null = null) => {
  const r = await enregistrerPermis(await getOrgId(), e, id);
  if (!r.ok) return r;
  await recordAudit({ entityType: "USER", entityId: e.vendeurId, action: id ? "UPDATE" : "CREATE", user, summary: `Porte-à-porte : permis ${e.codeMunicipalite} jusqu'au ${e.fin}` });
  revalidatePath(CHEMIN);
  return { ok: true, id: r.id };
});

export const supprimerPermisAction = action({ nom: "pap.vendeurs.supprimerPermis", roles: ROLES_GESTION_PAP }, () => async (_user, id: string) => {
  if (!(await supprimerPermis(await getOrgId(), id))) return { ok: false, error: "Permis introuvable." };
  revalidatePath(CHEMIN);
  return { ok: true };
});

/** Départ d'un vendeur (règle 5) : compte désactivé, session coupée, territoires et leads au remplaçant → { ok, territoires, leads }. */
export const desactiverVendeurAction = action({ nom: "pap.vendeurs.desactiver", roles: ["ADMIN"] }, () => async (user, vendeurId: string, remplacantId: string | null = null) => {
  const r = await desactiverVendeur(await getOrgId(), vendeurId, remplacantId);
  if (!r.ok) return r;
  await recordAudit({ entityType: "USER", entityId: vendeurId, action: "UPDATE", user, summary: `Porte-à-porte : vendeur désactivé (${r.territoires} territoire(s), ${r.leads} lead(s) réassigné(s))` });
  revalidatePath(CHEMIN);
  return { ok: true, territoires: r.territoires, leads: r.leads };
});

/** Décision de l'admin : commission malgré un lead ou une soumission antérieure pour l'adresse → { ok, id, montant }. */
export const forcerCommissionAction = action({ nom: "pap.commissions.forcer", roles: ["ADMIN"] }, () => async (user, quoteId: string) => {
  const r = await calculerCommission(quoteId, await getOrgId(), { forcer: true });
  if (!r.ok) return { ok: false, error: r.raison };
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Porte-à-porte : commission forcée (${r.montant.toFixed(2)} $)` });
  revalidatePath(CHEMIN);
  return { ok: true, id: r.commissionId, montant: r.montant };
});

export const approuverCommissionAction = action({ nom: "pap.commissions.approuver", roles: ["ADMIN"] }, () => async (user, id: string) => {
  if (!(await approuverCommission(await getOrgId(), id))) return { ok: false, error: "Seule une commission due peut être approuvée." };
  await recordAudit({ entityType: "USER", entityId: user.id, action: "UPDATE", user, summary: `Porte-à-porte : commission ${id} approuvée` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

export const payerCommissionAction = action({ nom: "pap.commissions.payer", roles: ["ADMIN"] }, () => async (user, id: string, periode: { debut: string; fin: string } | null = null) => {
  if (!(await marquerCommissionPayee(await getOrgId(), id, periode))) return { ok: false, error: "Seule une commission due ou approuvée peut être payée." };
  await recordAudit({ entityType: "USER", entityId: user.id, action: "UPDATE", user, summary: `Porte-à-porte : commission ${id} payée${periode ? ` (paie du ${periode.debut} au ${periode.fin})` : ""}` });
  revalidatePath(CHEMIN);
  return { ok: true };
});

export interface StatutModifiable { libelle?: string; couleur?: string; icone?: string | null; ordre?: number; grosBouton?: boolean; actif?: boolean; blocageJours?: number | null }

/** Réglage d'un statut de porte : on désactive, on ne supprime jamais ; les statuts automatiques gardent leur rôle. */
export const modifierStatutAction = action({ nom: "pap.statuts.modifier", roles: ["ADMIN"] }, () => async (user, id: string, m: StatutModifiable) => {
  if (m.couleur !== undefined && !/^#[0-9a-fA-F]{6}$/.test(m.couleur)) return { ok: false, error: "Couleur invalide (#rrggbb)." };
  if (m.libelle !== undefined && !m.libelle.trim()) return { ok: false, error: "Libellé requis." };
  if (m.blocageJours != null && !(Number.isInteger(m.blocageJours) && (m.blocageJours === -1 || (m.blocageJours > 0 && m.blocageJours <= 3650)))) return { ok: false, error: "Blocage invalide (jours, -1 = sans fin)." };
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const s = await db.statutPorte.findFirst({ where: { id }, select: { automatique: true, libelle: true } });
  if (!s) return { ok: false, error: "Statut introuvable." };
  if (s.automatique && m.grosBouton) return { ok: false, error: "Un statut automatique ne peut pas être un bouton." };
  if (m.grosBouton) {
    const autres = await db.statutPorte.count({ where: { grosBouton: true, actif: true, id: { not: id } } });
    if (autres >= 3) return { ok: false, error: "Trois gros boutons au plus : retirez-en un d'abord." };
  }
  await db.statutPorte.updateMany({
    where: { id },
    data: {
      ...(m.libelle !== undefined ? { libelle: m.libelle.trim().slice(0, 60) } : {}),
      ...(m.couleur !== undefined ? { couleur: m.couleur } : {}),
      ...(m.icone !== undefined ? { icone: m.icone } : {}),
      ...(m.ordre !== undefined ? { ordre: Math.round(m.ordre) } : {}),
      ...(m.grosBouton !== undefined ? { grosBouton: m.grosBouton } : {}),
      ...(m.actif !== undefined ? { actif: m.actif } : {}),
      ...(m.blocageJours !== undefined ? { blocageJours: m.blocageJours } : {}),
    },
  });
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user, summary: `Porte-à-porte : statut « ${s.libelle} » modifié` });
  revalidatePath(CHEMIN);
  return { ok: true };
});
