"use server";

/**
 * L5-08 (vague 22) — tablettes de pointage appairées (lib/kiosque/appareil.ts), ADMIN seulement. Rien n'est envoyé.
 * Le CODE d'appairage n'est rendu qu'à l'écran de l'ADMIN ; le JETON d'appareil n'est jamais rendu à personne (il naît
 * sur la tablette, à l'échange du code). Pont MCP : lib/mcp/pont/modules/kiosque.ts (création sans le code, révocation,
 * liste) ; equipe.kiosqueCode exclu du MCP (pont/exclusions.ts : il rend un code secret).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { AppareilRefuse, codeAffiche, creerAppareil, debloquerAppareil, listerAppareils, nouveauCodeAppareil, revoquerAppareil } from "@/lib/kiosque/appareil";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Crée un appareil et rend son 1er code d'appairage (10 min, usage unique) à taper sur la tablette (/borne). */
export const creerAppareilKiosque = action({ nom: "equipe.kiosqueCreer", roles: ["ADMIN"] }, () => async (user, nom: string) => {
  const { db, orgId } = await prismaOrg();
  try {
    const a = await creerAppareil(db, { organizationId: orgId, nom: typeof nom === "string" ? nom : "", creeParId: user.id });
    journal.info(`[kiosque] appareil ${a.id} créé par ${user.id}`);
    revalidatePath("/equipe/kiosques");
    return { ok: true as const, id: a.id, code: codeAffiche(a.code), expireLe: a.expireLe.toISOString() };
  } catch (e) {
    if (e instanceof AppareilRefuse) return { ok: false as const, error: e.message };
    throw e;
  }
});

/** Nouveau code d'appairage pour un appareil non révoqué (tablette remplacée, code expiré). Écran de l'ADMIN seulement. */
export const codeAppareilKiosque = action({ nom: "equipe.kiosqueCode", roles: ["ADMIN"] }, () => async (user, id: string) => {
  if (typeof id !== "string" || !id) return { ok: false as const, error: "Appareil manquant." };
  const { db, orgId } = await prismaOrg();
  const r = await nouveauCodeAppareil(db, orgId, id);
  if (!r) return { ok: false as const, error: "Appareil introuvable ou révoqué." };
  journal.info(`[kiosque] nouveau code d'appairage pour ${id} par ${user.id}`);
  revalidatePath("/equipe/kiosques");
  return { ok: true as const, code: codeAffiche(r.code), expireLe: r.expireLe.toISOString() };
});

/** Révoque (définitif) : la tablette affiche « appareil révoqué » à son prochain appel et ne pointe plus. */
export const revoquerAppareilKiosque = action({ nom: "equipe.kiosqueRevoquer", roles: ["ADMIN"] }, () => async (user, id: string) => {
  if (typeof id !== "string" || !id) return { ok: false as const, error: "Appareil manquant." };
  const { db, orgId } = await prismaOrg();
  const ok = await revoquerAppareil(db, orgId, id);
  if (!ok) return { ok: false as const, error: "Appareil introuvable ou déjà révoqué." };
  journal.info(`[kiosque] appareil ${id} révoqué par ${user.id}`);
  revalidatePath("/equipe/kiosques");
  return { ok: true as const };
});

/** Débloque une tablette bloquée par trop de NIP ratés (compteurs de l'appareil remis à zéro ; ceux des employés restent). */
export const debloquerAppareilKiosque = action({ nom: "equipe.kiosqueDebloquer", roles: ["ADMIN"] }, () => async (user, id: string) => {
  if (typeof id !== "string" || !id) return { ok: false as const, error: "Appareil manquant." };
  const { db, orgId } = await prismaOrg();
  const ok = await debloquerAppareil(db, orgId, id);
  if (!ok) return { ok: false as const, error: "Appareil introuvable ou révoqué." };
  journal.info(`[kiosque] appareil ${id} débloqué par ${user.id}`);
  revalidatePath("/equipe/kiosques");
  return { ok: true as const };
});

/** Appareils de l'entreprise (jamais de jeton ni de code). */
export const listerAppareilsKiosque = action({ nom: "equipe.kiosquesLister", roles: ["ADMIN"] }, () => async () => {
  const { db, orgId } = await prismaOrg();
  const l = await listerAppareils(db, orgId);
  return {
    ok: true as const,
    appareils: l.map((a) => ({
      id: a.id,
      nom: a.nom,
      appaire: a.appaire,
      appaireLe: iso(a.appaireLe),
      derniereUtilisation: iso(a.derniereUtilisation),
      codeEnAttenteJusqua: iso(a.codeEnAttenteJusqua),
      revoqueLe: iso(a.revoqueLe),
      createdAt: a.createdAt.toISOString(),
      appaireIp: a.appaireIp,
      appaireAgent: a.appaireAgent,
      bloque: a.bloque,
    })),
  };
});
