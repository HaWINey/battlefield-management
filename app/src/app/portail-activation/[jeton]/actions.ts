"use server";

import { headers } from "next/headers";
import { activerCompte, erreurMotDePasse } from "@/lib/portail/activation";
import { verifierLimite } from "@/lib/rate-limit";

/** Choisir son mot de passe (page publique, protégée par le lien à usage unique). */
export async function choisirMotDePasse(jeton: string, motDePasse: string, confirmation: string): Promise<{ ok: boolean; error?: string }> {
  const h = headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "inconnue";
  if (!verifierLimite(`portail:activation:${ip}`, 10, 15 * 60_000).ok) return { ok: false, error: "Trop d'essais. Réessayez dans 15 minutes." };
  if (typeof jeton !== "string" || typeof motDePasse !== "string" || typeof confirmation !== "string") return { ok: false, error: "Saisie invalide." };
  const err = erreurMotDePasse(motDePasse, confirmation);
  if (err) return { ok: false, error: err };
  const r = await activerCompte(jeton, motDePasse);
  return r.ok ? { ok: true } : { ok: false, error: r.erreur };
}
