"use server";
/**
 * Numéros internes des textos entrants (L2A-34) : réglage d'organisation `sms:numeros_internes`. Un texto venu d'un de
 * ces numéros (L'admin, bureau…) n'est jamais traité comme un client (webhook Twilio). Pilotable par le MCP (modules/marketing.ts).
 */
import { action } from "@/server/action";
import { reglagesOrg } from "@/lib/reglages";
import { recordAudit } from "@/lib/audit";
import { CLE_NUMEROS_INTERNES, lireNumerosInternes, normaliserNumero } from "@/lib/sms-internes";

/** Liste actuelle (défaut = les 4 numéros de Exemple si rien n'est réglé). */
export const lireNumerosInternesAction = action({ nom: "marketing.numerosInternesLire", roles: ["ADMIN"] }, () => async (): Promise<{ ok: true; numeros: string[]; parDefaut: boolean }> => {
  const brut = await (await reglagesOrg()).lire(CLE_NUMEROS_INTERNES);
  return { ok: true, numeros: lireNumerosInternes(brut), parDefaut: brut === null };
});

/** Remplace la liste des numéros internes. Un numéro illisible refuse tout (rien n'est changé). */
export const reglerNumerosInternes = action({ nom: "marketing.numerosInternesRegler", roles: ["ADMIN"] }, () => async (user, numeros: string[]): Promise<{ ok: boolean; error?: string; numeros?: string[] }> => {
  const bruts = (Array.isArray(numeros) ? numeros : []).map((n) => String(n ?? "").trim()).filter(Boolean);
  const illisibles = bruts.filter((n) => !normaliserNumero(n));
  if (illisibles.length) return { ok: false, error: `Numéro(s) illisible(s) : ${illisibles.join(", ")} (10 chiffres attendus).` };
  const liste = [...new Set(bruts.map((n) => normaliserNumero(n) as string))];
  await (await reglagesOrg()).ecrire(CLE_NUMEROS_INTERNES, JSON.stringify(liste));
  await recordAudit({ entityType: "ORGANISATION", entityId: CLE_NUMEROS_INTERNES, action: "UPDATE", user, summary: `Numéros internes des textos : ${liste.join(", ") || "aucun"}` });
  return { ok: true, numeros: liste };
});
