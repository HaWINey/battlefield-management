/**
 * Carte « À faire » du tableau de bord : éléments RETIRÉS par un utilisateur.
 *
 * Les éléments de cette carte sont calculés automatiquement (soumission à préparer, lead à
 * rappeler, RDV…). Retirer = mémoriser sa clé, PAR UTILISATEUR, dans AppSetting (aucune
 * migration). La clé contient la date de la situation (RDV, rappel, échéance…) : si la
 * situation change, la clé change et l'élément revient — on ne masque jamais une NOUVELLE alerte.
 */

import { reglagesOrg } from "@/lib/reglages";

const cleReglage = (userId: string) => `dashboard:a-faire-retires:${userId}`;
/** Au-delà, une clé retirée est oubliée (la liste ne grossit pas sans fin). */
const DUREE_MEMOIRE_MS = 120 * 24 * 3600 * 1000;

export async function lireRetraits(userId: string): Promise<Record<string, string>> {
  const r = await (await reglagesOrg()).lire(cleReglage(userId));
  if (r === null) return {};
  try {
    const v = JSON.parse(r) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export async function modifierRetraits(userId: string, maj: (r: Record<string, string>) => Record<string, string>): Promise<void> {
  const limite = Date.now() - DUREE_MEMOIRE_MS;
  const suivant = Object.fromEntries(
    Object.entries(maj(await lireRetraits(userId))).filter(([, le]) => Date.parse(le) > limite),
  );
  const value = JSON.stringify(suivant);
  await (await reglagesOrg()).ecrire(cleReglage(userId), value);
}
