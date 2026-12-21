import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chiffrer, dechiffrer, chiffrementDisponible } from "./chiffrement";
import { verifierTotp, nouveauSecretTotp, uriOtpauth, nouveauxCodesSecours, empreinteCodeSecours } from "./totp";

/**
 * Second facteur (étape 0 R9) : obligatoire pour les rôles ci-dessous (PROPRIETAIRE = ADMIN, SUPERADMIN,
 * COMPTABLE), optionnel pour les autres. Un compte obligé mais pas encore inscrit
 * se connecte, puis est renvoyé vers /securite tant qu'il n'a pas activé la 2FA (middleware).
 */
export const ROLES_2FA_OBLIGATOIRE: readonly Role[] = ["SUPERADMIN", "ADMIN", "COMPTABLE"];

export type ResultatSecondFacteur = "non_inscrit" | "ok" | "requis" | "invalide";

/** Vérifie le code d'un compte inscrit. Un code de secours valide est CONSOMMÉ (usage unique). */
export async function verifierSecondFacteur(userId: string, code: string | undefined | null, maintenant = Date.now()): Promise<ResultatSecondFacteur> {
  const tf = await prisma.userTwoFactor.findUnique({ where: { userId } });
  if (!tf?.actifDepuis) return "non_inscrit";
  const c = (code ?? "").trim();
  if (!c) return "requis";
  if (/^\d{6}$/.test(c.replace(/\s/g, ""))) return verifierTotp(dechiffrer(tf.secret), c, maintenant) ? "ok" : "invalide";
  const e = empreinteCodeSecours(c);
  if (!tf.codesSecours.includes(e)) return "invalide";
  // Consommation atomique : ne réussit que si le code est encore dans la liste (deux connexions simultanées).
  const n = await prisma.$executeRaw`UPDATE "UserTwoFactor" SET "codesSecours" = array_remove("codesSecours", ${e}), "updatedAt" = now()
    WHERE "userId" = ${userId} AND ${e} = ANY("codesSecours")`;
  return n === 1 ? "ok" : "invalide";
}

export async function doitActiver2fa(userId: string, role: Role): Promise<boolean> {
  if (!ROLES_2FA_OBLIGATOIRE.includes(role) || !chiffrementDisponible()) return false;
  const tf = await prisma.userTwoFactor.findUnique({ where: { userId }, select: { actifDepuis: true } });
  return !tf?.actifDepuis;
}

/** Étape 1 de l'inscription : nouveau secret (chiffré), pas encore actif. */
export async function commencerInscription2fa(userId: string, email: string, emetteur: string): Promise<{ secret: string; uri: string }> {
  const secret = nouveauSecretTotp();
  await prisma.userTwoFactor.upsert({
    where: { userId },
    create: { userId, secret: chiffrer(secret), codesSecours: [] },
    update: { secret: chiffrer(secret), actifDepuis: null, codesSecours: [] },
  });
  return { secret, uri: uriOtpauth(secret, email, emetteur) };
}

/** Étape 2 : un premier code juste active la 2FA et renvoie les 10 codes de secours (affichés une seule fois). */
export async function confirmerInscription2fa(userId: string, code: string): Promise<{ ok: true; codes: string[] } | { ok: false; error: string }> {
  const tf = await prisma.userTwoFactor.findUnique({ where: { userId } });
  if (!tf) return { ok: false, error: "Commencez par « Activer »." };
  if (tf.actifDepuis) return { ok: false, error: "La 2FA est déjà active." };
  if (!verifierTotp(dechiffrer(tf.secret), code)) return { ok: false, error: "Code invalide : vérifiez l'heure du téléphone et réessayez." };
  const { codes, empreintes } = nouveauxCodesSecours();
  await prisma.userTwoFactor.update({ where: { userId }, data: { actifDepuis: new Date(), codesSecours: empreintes } });
  return { ok: true, codes };
}

/** Nouveaux codes de secours (les anciens deviennent invalides) — exige un code TOTP valide. */
export async function regenererCodesSecours(userId: string, code: string): Promise<{ ok: true; codes: string[] } | { ok: false; error: string }> {
  const tf = await prisma.userTwoFactor.findUnique({ where: { userId } });
  if (!tf?.actifDepuis) return { ok: false, error: "2FA non active." };
  if (!verifierTotp(dechiffrer(tf.secret), code)) return { ok: false, error: "Code invalide." };
  const { codes, empreintes } = nouveauxCodesSecours();
  await prisma.userTwoFactor.update({ where: { userId }, data: { codesSecours: empreintes } });
  return { ok: true, codes };
}

export async function journaliserConnexion(e: { userId?: string | null; email: string; succes: boolean; motif?: string; ip?: string | null; userAgent?: string | null }): Promise<void> {
  await prisma.loginEvent.create({
    data: { userId: e.userId ?? null, email: e.email.slice(0, 200), succes: e.succes, motif: e.motif ?? null, ip: e.ip ?? null, userAgent: e.userAgent?.slice(0, 300) ?? null },
  });
}
