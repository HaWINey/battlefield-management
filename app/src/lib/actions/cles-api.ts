"use server";

/**
 * Réglages → API : clés de l'API publique /api/v1 (lib/api-publique). ADMIN / SUPERADMIN seulement.
 * Gèrent des IDENTIFIANTS : jamais pilotables par le MCP (lib/mcp/pont/exclusions.ts, raison « jetons »).
 * La clé en clair n'est rendue qu'une fois (création), jamais gardée ni journalisée.
 */
import { revalidatePath } from "next/cache";
import { action, ErreurChamp } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { expirationDe, genererCle, nomCleValide } from "@/lib/api-publique/cles";

const CHEMIN = "/reglages/api";
/** Garde-fou : nombre de clés actives par organisation. */
const MAX_CLES_ACTIVES = 25;

export const creerCleApi = action({ nom: "cleApi.creer", roles: ["SUPERADMIN", "ADMIN"] }, () => async (user, entree: { nom: string; expirationJours?: number | string | null }): Promise<{ ok: boolean; error?: string; champs?: Record<string, string>; id?: string; cle?: string; prefixe?: string }> => {
  // Audit API v1, M3 : une session support (agent de la plateforme au nom d'un admin) ne repart jamais avec un
  // identifiant PERMANENT de la compagnie, qui survivrait à la fin de la session.
  if (user.support) return { ok: false, error: "Création de clé impossible en session support : l'administrateur de l'entreprise doit la créer lui-même." };
  const nom = nomCleValide(entree?.nom);
  if (!nom) throw new ErreurChamp("nom", "Donner un nom à la clé (ex. « Zapier », « ChatGPT »).");
  const maintenant = new Date();
  const expireAt = expirationDe(entree?.expirationJours, maintenant);
  if (expireAt === "invalide") throw new ErreurChamp("expirationJours", "Expiration : 1 à 730 jours, ou aucune.");
  const { db, orgId } = await prismaOrg();
  const actives = await db.cleApi.count({ where: { organizationId: orgId, revoqueeAt: null, OR: [{ expireAt: null }, { expireAt: { gt: maintenant } }] } });
  if (actives >= MAX_CLES_ACTIVES) return { ok: false, error: `Déjà ${actives} clés actives : en révoquer une d'abord.` };
  const g = genererCle();
  const c = await db.cleApi.create({
    data: { organizationId: orgId, creeParId: user.id, nom, prefixe: g.prefixe, empreinte: g.empreinte, expireAt },
    select: { id: true },
  });
  await db.auditLog
    .create({
      data: { organizationId: orgId, entityType: "USER", entityId: user.id, action: "CREATE", userId: user.id, userName: user.name ?? user.email ?? "?", summary: `Clé d'API « ${nom} » créée (${g.prefixe}…)`, changes: { cleId: c.id, expireAt: expireAt?.toISOString() ?? null } },
    })
    .catch((e) => journal.warn("[api] journal de création de clé", (e as Error).message));
  revalidatePath(CHEMIN);
  return { ok: true, id: c.id, cle: g.cle, prefixe: g.prefixe };
});

export const revoquerCleApi = action({ nom: "cleApi.revoquer", roles: ["SUPERADMIN", "ADMIN"] }, () => async (user, id: string): Promise<{ ok: boolean; error?: string }> => {
  if (typeof id !== "string" || !id) return { ok: false, error: "Clé introuvable." };
  const { db, orgId } = await prismaOrg();
  const r = await db.cleApi.updateMany({ where: { organizationId: orgId, id, revoqueeAt: null }, data: { revoqueeAt: new Date() } });
  if (r.count === 0) return { ok: false, error: "Clé introuvable ou déjà révoquée." };
  await db.auditLog
    .create({ data: { organizationId: orgId, entityType: "USER", entityId: user.id, action: "UPDATE", userId: user.id, userName: user.name ?? user.email ?? "?", summary: "Clé d'API révoquée", changes: { cleId: id } } })
    .catch((e) => journal.warn("[api] journal de révocation de clé", (e as Error).message));
  revalidatePath(CHEMIN);
  return { ok: true };
});
