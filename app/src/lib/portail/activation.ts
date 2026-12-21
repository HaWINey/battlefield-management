/**
 * Lien « choisir mon mot de passe » d'un compte du portail : à USAGE UNIQUE, expire après 72 h.
 * Seule l'EMPREINTE sha256 du jeton est gardée en base : une fuite de la base ne donne aucun lien utilisable.
 * C'est Exemple qui crée le compte (lib/portail/operatrice.ts) ; le sous-traitant ne fait que choisir son mot de passe.
 */
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { orgDeLigne, prismaDeLigne } from "@/lib/organisation/ligne";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { organisationDisponible } from "@/lib/organisation/statut";
import { recordAudit } from "@/lib/audit";
import { nomEntreprise } from "./entreprise";

export const DUREE_JETON_MS = 72 * 3600_000;
export const MOT_DE_PASSE_MIN = 12;

export const empreinteJeton = (jeton: string) => createHash("sha256").update(jeton, "utf8").digest("hex");

/**
 * Organisation d'un compte du portail (étape 7, lot 4) : celle de la fiche du sous-traitant qu'il représente
 * (User n'est pas scopé ; jamais l'organisation active à l'aveugle). null = compte sans sous-traitant.
 */
async function orgDuCompte(userId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { sousTraitantId: true } });
  return u?.sousTraitantId ? orgDeLigne("SousTraitant", "id", u.sousTraitantId) : null;
}

/** Nouveau lien pour `userId` ; les liens précédents non utilisés deviennent invalides. */
export async function creerJeton(userId: string, maintenant = new Date()): Promise<{ jeton: string; expireLe: Date }> {
  const jeton = randomBytes(32).toString("base64url");
  const expireLe = new Date(maintenant.getTime() + DUREE_JETON_MS);
  const orgId = await orgDuCompte(userId);
  if (!orgId) throw new Error("Compte du portail sans sous-traitant");
  const db = prismaPourOrg(prisma, orgId);
  await db.$transaction([
    db.jetonActivation.updateMany({ where: { userId, utiliseLe: null, expireLe: { gt: maintenant } }, data: { expireLe: maintenant } }),
    db.jetonActivation.create({ data: { organizationId: orgId, userId, empreinte: empreinteJeton(jeton), expireLe } }),
  ]);
  return { jeton, expireLe };
}

/** Le compte visé par un lien valide (non utilisé, non expiré, compte sous-traitant actif) ; sinon null. */
export async function compteDuJeton(jeton: string, maintenant = new Date()): Promise<{ userId: string; nom: string } | null> {
  if (!/^[A-Za-z0-9_-]{30,64}$/.test(jeton)) return null;
  // Sans session : l'organisation est celle de la ligne trouvée par l'empreinte (unique globale).
  const o = await prismaDeLigne("JetonActivation", "empreinte", empreinteJeton(jeton));
  if (!o) return null;
  if (!(await organisationDisponible(o.orgId))) return null; // module 13 R15/R17 : entreprise suspendue ou fermée
  const j = await o.db.jetonActivation.findUnique({
    where: { empreinte: empreinteJeton(jeton) },
    select: { utiliseLe: true, expireLe: true, user: { select: { id: true, name: true, role: true, active: true, sousTraitantId: true } } },
  });
  if (!j || j.utiliseLe || j.expireLe <= maintenant) return null;
  if (j.user.role !== "SOUS_TRAITANT" || !j.user.active || !j.user.sousTraitantId) return null;
  return { userId: j.user.id, nom: j.user.name };
}

/**
 * Nom de l'entreprise qui a envoyé ce lien (organisation de la ligne du jeton, utilisé ou expiré compris) ; null si
 * le jeton est inconnu. Audit 2e organisation (C3) : jamais le nom de l'organisation par défaut.
 */
export async function nomDuJeton(jeton: string): Promise<string | null> {
  if (typeof jeton !== "string" || !/^[A-Za-z0-9_-]{30,64}$/.test(jeton)) return null;
  const orgId = await orgDeLigne("JetonActivation", "empreinte", empreinteJeton(jeton));
  return orgId ? nomEntreprise(orgId) : null;
}

/** Lien inconnu : aucune organisation connue, texte neutre. */
export const ENTREPRISE_INCONNUE = "l'entreprise qui vous l'a envoyé";

export function erreurMotDePasse(mdp: string, confirmation: string): string | null {
  if (mdp.length < MOT_DE_PASSE_MIN) return `Le mot de passe doit avoir au moins ${MOT_DE_PASSE_MIN} caractères.`;
  if (mdp.length > 200) return "Mot de passe trop long.";
  if (mdp !== confirmation) return "Les deux mots de passe ne sont pas identiques.";
  return null;
}

/**
 * Consomme le lien et pose le mot de passe. Usage unique GARANTI par la base : le jeton est marqué
 * utilisé par un UPDATE conditionnel (utiliseLe IS NULL) — deux envois simultanés ne passent pas tous les deux.
 */
export async function activerCompte(jeton: string, motDePasse: string, maintenant = new Date()): Promise<{ ok: true; courriel: string } | { ok: false; erreur: string }> {
  // Audit 2e organisation (C3) : nom et journal de la compagnie de la LIGNE du jeton, jamais de l'organisation par défaut.
  const o = typeof jeton === "string" && /^[A-Za-z0-9_-]{30,64}$/.test(jeton) ? await prismaDeLigne("JetonActivation", "empreinte", empreinteJeton(jeton)) : null;
  const nom = async () => (o ? nomEntreprise(o.orgId) : ENTREPRISE_INCONNUE);
  const compte = o ? await compteDuJeton(jeton, maintenant) : null;
  if (!o || !compte) return { ok: false, erreur: `Ce lien n'est plus valide. Demandez un nouveau lien à ${await nom()}.` };
  const hash = await bcrypt.hash(motDePasse, 12);
  const r = await o.db.$transaction(async (tx) => {
    const pris = await tx.jetonActivation.updateMany({
      where: { empreinte: empreinteJeton(jeton), utiliseLe: null, expireLe: { gt: maintenant } },
      data: { utiliseLe: maintenant },
    });
    if (pris.count !== 1) return null;
    return tx.user.update({ where: { id: compte.userId }, data: { passwordHash: hash }, select: { id: true, name: true, email: true, sousTraitantId: true } });
  });
  if (!r) return { ok: false, erreur: `Ce lien vient d'être utilisé. Demandez un nouveau lien à ${await nom()}.` };
  await avecOrganisation(o.orgId, () =>
    recordAudit({
      entityType: "PORTAIL_SOUS_TRAITANT",
      entityId: r.sousTraitantId ?? r.id,
      action: "UPDATE",
      user: r,
      summary: `Portail : mot de passe choisi par ${r.name} (lien d'activation utilisé)`,
    }),
  );
  return { ok: true, courriel: r.email };
}

/**
 * Changement de mot de passe PAR LE SOUS-TRAITANT, depuis le portail (connecté). Exige le mot de passe
 * actuel. Le mot de passe n'est jamais journalisé : seul le fait « mot de passe changé » va dans AuditLog.
 * Les liens d'activation encore valides sont annulés (le compte a désormais un mot de passe connu de lui seul).
 */
export async function changerMotDePasse(
  userId: string,
  actuel: string,
  nouveau: string,
  confirmation: string,
  maintenant = new Date(),
): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const err = erreurMotDePasse(nouveau, confirmation);
  if (err) return { ok: false, erreur: err };
  if (nouveau === actuel) return { ok: false, erreur: "Le nouveau mot de passe doit être différent de l'actuel." };
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, active: true, sousTraitantId: true, passwordHash: true },
  });
  if (!u || u.role !== "SOUS_TRAITANT" || !u.active || !u.sousTraitantId) return { ok: false, erreur: "Compte introuvable ou désactivé." };
  if (!(await bcrypt.compare(actuel, u.passwordHash))) return { ok: false, erreur: "Mot de passe actuel incorrect." };
  const hash = await bcrypt.hash(nouveau, 12);
  const orgId = await orgDeLigne("SousTraitant", "id", u.sousTraitantId);
  if (!orgId) return { ok: false, erreur: "Compte introuvable ou désactivé." };
  const db = prismaPourOrg(prisma, orgId);
  await db.$transaction([
    db.user.update({ where: { id: u.id }, data: { passwordHash: hash } }),
    db.jetonActivation.updateMany({ where: { userId: u.id, utiliseLe: null, expireLe: { gt: maintenant } }, data: { expireLe: maintenant } }),
  ]);
  await recordAudit({
    entityType: "PORTAIL_SOUS_TRAITANT",
    entityId: u.sousTraitantId,
    action: "UPDATE",
    user: { id: u.id, name: u.name },
    summary: `Portail : mot de passe changé par ${u.name}`,
  });
  return { ok: true };
}
