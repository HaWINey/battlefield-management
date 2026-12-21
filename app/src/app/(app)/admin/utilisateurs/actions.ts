"use server";

import { getOrgId } from "@/lib/organisation/contexte";
import { action } from "@/server/action";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { canEditUser, assignableRoles } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { comptePartage, membershipInitial, retirerAppartenance, synchroniserMembership, utilisateurDeLOrganisation } from "@/lib/organisation/membres";
import { messageComptePartage, peutModifierCompteGlobal } from "@/lib/organisation/compte-partage";
import { InvitationRefusee, inviterSiCompteExistant } from "@/lib/organisation/invitation";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import type { Role } from "@prisma/client";

/**
 * Compte GLOBAL (table User, commune à toutes les entreprises — audit « 2e organisation » C1/C2, décision du
 * propriétaire 2026-12-19) : mot de passe, nom et User.active d'un compte PARTAGÉ avec une autre entreprise (ou de la
 * plateforme) ne sont changés que par le titulaire ou la plateforme ; ici, l'administrateur n'agit alors que sur
 * l'appartenance à SA compagnie (rôle, accès retiré). Compte qui n'appartient qu'à sa compagnie : comme avant.
 */
async function globalModifiable(actor: { id: string; plateforme?: boolean }, id: string, orgId: string): Promise<boolean> {
  if (peutModifierCompteGlobal(actor, { id, partage: true })) return true; // plateforme ou titulaire : sans lecture
  return !(await comptePartage(id, orgId));
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

const createSchema = z.object({
  name: z.string().trim().min(1, "Le nom est requis"),
  email: z.string().trim().email("Courriel invalide"),
  password: z.string().min(6, "Mot de passe : 6 caractères minimum"),
  role: z.enum(["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "COMPTABLE", "FIELD", "VENDEUR_PAP"]),
});

async function activeSuperadminCount(): Promise<number> {
  return prisma.user.count({ where: { role: "SUPERADMIN", active: true } });
}

export const createUser = action({ nom: "admin.utilisateurs.createUser", roles: ["ADMIN"] }, () => async (actor, formData: FormData): Promise<ActionResult> => {
  const parsed = createSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    role: formData.get("role") ?? "OFFICE",
  });
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  if (!assignableRoles(actor.role).includes(d.role)) {
    return { ok: false, error: "Vous ne pouvez pas attribuer ce rôle" };
  }
  // Courriel déjà inscrit (ici ou dans une autre entreprise) : invitation à ACCEPTER par la personne, et la MÊME réponse
  // qu'un nouveau compte (audit C1 : aucune fuite d'existence, aucun membre ajouté sans consentement).
  try {
    if (await inviterSiCompteExistant(await getOrgId(), { nom: d.name, courriel: d.email, role: d.role }, actor)) {
      revalidatePath("/reglages/utilisateurs");
      return { ok: true };
    }
  } catch (e) {
    if (e instanceof InvitationRefusee) return { ok: false, error: e.message };
    throw e;
  }
  const passwordHash = await bcrypt.hash(d.password, 10);
  const memberships = await membershipInitial(d.role); // limite `utilisateurs` : QuotaDepasse, comme pour une invitation
  let created;
  try {
    created = await prisma.user.create({
      data: { name: d.name, email: d.email.toLowerCase(), passwordHash, role: d.role, memberships },
    });
  } catch {
    return { ok: false, error: "Ce courriel est déjà utilisé" };
  }
  await recordAudit({
    entityType: "USER",
    entityId: created.id,
    action: "CREATE",
    user: actor,
    summary: `Utilisateur « ${created.name} » créé (${d.role})`,
  });
  revalidatePath("/reglages/utilisateurs");
  return { ok: true };
});

export const updateUser = action({ nom: "admin.utilisateurs.updateUser", roles: ["ADMIN"] }, () => async (actor, id: string, formData: FormData): Promise<ActionResult> => {
  const target = await utilisateurDeLOrganisation(id); // compte d'une autre organisation = introuvable (T7.11)
  if (!target) return { ok: false, error: "Utilisateur introuvable" };
  if (!canEditUser(actor.role, target.role)) {
    return { ok: false, error: "Action non autorisée sur ce compte" };
  }

  const name = String(formData.get("name") ?? "").trim();
  const role = String(formData.get("role") ?? "OFFICE") as Role;
  const active = formData.get("active") === "on";
  if (!name) return { ok: false, error: "Le nom est requis" };
  if (!assignableRoles(actor.role).includes(role)) {
    return { ok: false, error: "Vous ne pouvez pas attribuer ce rôle" };
  }

  // Empêcher de retirer le dernier super-admin actif.
  const losingSuper = target.role === "SUPERADMIN" && (role !== "SUPERADMIN" || !active);
  if (losingSuper && (await activeSuperadminCount()) <= 1) {
    return { ok: false, error: "Impossible : c'est le dernier super-admin actif." };
  }
  if (target.id === actor.id && !active) {
    return { ok: false, error: "Vous ne pouvez pas désactiver votre propre compte." };
  }

  const orgId = await getOrgId();
  if (!(await globalModifiable(actor, id, orgId))) {
    // Compte partagé : seulement l'appartenance à CETTE entreprise (rôle, accès), jamais le compte global.
    if (name !== target.name) return { ok: false, error: messageComptePartage("nom") };
    if (active && !target.active) return { ok: false, error: messageComptePartage("compteActif") };
    await synchroniserMembership(id, role);
    if (!active) await retirerAppartenance(id, orgId);
    viderCacheAppartenance(id);
    await recordAudit({
      entityType: "USER",
      entityId: id,
      action: "UPDATE",
      user: actor,
      summary: `Accès de « ${target.name} » à l'entreprise mis à jour (rôle ${role}, ${active ? "actif" : "retiré"}) — compte partagé, compte global inchangé`,
    });
    revalidatePath("/reglages/utilisateurs");
    return { ok: true };
  }

  await prisma.user.update({ where: { id }, data: { name, role, active } });
  await synchroniserMembership(id, role);
  viderCacheAppartenance(id); // rôle / désactivation : effet immédiat
  await recordAudit({
    entityType: "USER",
    entityId: id,
    action: "UPDATE",
    user: actor,
    summary: `Compte « ${name} » mis à jour (rôle ${role}, ${active ? "actif" : "désactivé"})`,
  });
  revalidatePath("/reglages/utilisateurs");
  return { ok: true };
});

export const setUserPassword = action({ nom: "admin.utilisateurs.setUserPassword", roles: ["ADMIN"] }, () => async (actor, id: string, password: string): Promise<ActionResult> => {
  const target = await utilisateurDeLOrganisation(id); // compte d'une autre organisation = introuvable (T7.11)
  if (!target) return { ok: false, error: "Utilisateur introuvable" };
  if (!canEditUser(actor.role, target.role)) {
    return { ok: false, error: "Action non autorisée sur ce compte" };
  }
  if (!(await globalModifiable(actor, id, await getOrgId()))) return { ok: false, error: messageComptePartage("motDePasse") };
  if (password.length < 6) return { ok: false, error: "6 caractères minimum" };
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.update({ where: { id }, data: { passwordHash } });
  await recordAudit({
    entityType: "USER",
    entityId: id,
    action: "UPDATE",
    user: actor,
    summary: `Mot de passe réinitialisé pour « ${target.name} »`,
  });
  return { ok: true };
});

export const toggleUserActive = action({ nom: "admin.utilisateurs.toggleUserActive", roles: ["ADMIN"] }, () => async (actor, id: string, active: boolean): Promise<ActionResult> => {
  const target = await utilisateurDeLOrganisation(id); // compte d'une autre organisation = introuvable (T7.11)
  if (!target) return { ok: false, error: "Utilisateur introuvable" };
  if (!canEditUser(actor.role, target.role)) {
    return { ok: false, error: "Action non autorisée sur ce compte" };
  }
  if (target.id === actor.id && !active) {
    return { ok: false, error: "Vous ne pouvez pas désactiver votre propre compte." };
  }
  const orgId = await getOrgId();
  if (!(await globalModifiable(actor, id, orgId))) {
    // Compte partagé : « Désactiver » retire l'accès à CETTE entreprise seulement (le compte global et l'accès aux
    // autres entreprises restent) ; il ne peut pas réactiver un compte global désactivé.
    if (active) return { ok: false, error: messageComptePartage("compteActif") };
    await retirerAppartenance(id, orgId);
    viderCacheAppartenance(id);
    await recordAudit({
      entityType: "USER",
      entityId: id,
      action: "UPDATE",
      user: actor,
      summary: `Accès à l'entreprise retiré pour « ${target.name} » (compte partagé, compte global inchangé)`,
    });
    revalidatePath("/reglages/utilisateurs");
    return { ok: true };
  }
  if (!active && target.role === "SUPERADMIN" && (await activeSuperadminCount()) <= 1) {
    return { ok: false, error: "Impossible : c'est le dernier super-admin actif." };
  }
  if (active && !target.active) {
    // Module 13 §5 : limite `utilisateurs` (Exemple : aucune).
    const { verifierPlaceUtilisateur } = await import("@/lib/acces/quotas");
    await verifierPlaceUtilisateur(orgId);
  }
  await prisma.user.update({ where: { id }, data: { active } });
  viderCacheAppartenance(id); // désactivation : effet immédiat
  await recordAudit({
    entityType: "USER",
    entityId: id,
    action: "UPDATE",
    user: actor,
    summary: `Accès ${active ? "activé" : "désactivé"} pour « ${target.name} »`,
  });
  revalidatePath("/reglages/utilisateurs");
  return { ok: true };
});
