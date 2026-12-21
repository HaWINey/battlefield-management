"use server";
import { journal } from "@/lib/journal";

import { prismaOrg } from "@/lib/organisation/db";
import { envoyerEntente, verifierSignatureEnvoi } from "@/lib/partenaires/entente";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { MESSAGE_INDISPONIBLE } from "@/lib/organisation/statut";

/**
 * Action du lien texté à l'admin (« ✅ Envoyer l'entente »). Seul le bouton (POST)
 * envoie : les aperçus de liens des messageries font des GET et ne déclenchent rien.
 * Le lien signé HMAC fait office d'accès : on le revérifie ici.
 */
export type ResultatEnvoi = { ok: true; courriel: string; deja: boolean } | { ok: false; erreur: string };

async function _envoyerEntenteDepuisLien(rid: string, sig: string): Promise<ResultatEnvoi> {
  if (typeof rid !== "string" || typeof sig !== "string" || !verifierSignatureEnvoi(rid, sig)) {
    return { ok: false, erreur: "Lien invalide." };
  }
  try {
    const r = await envoyerEntente(rid);
    if (!r.ok) return { ok: false, erreur: r.erreur };
    const p = await (await prismaOrg()).db.referrer.findUnique({ where: { id: rid }, select: { email: true } });
    return { ok: true, courriel: p?.email ?? "", deja: !!r.deja };
  } catch (e) {
    journal.error("[entente] envoi depuis le lien:", (e as Error).message);
    return { ok: false, erreur: `Échec de l'envoi : ${(e as Error).message}` };
  }
}

export async function envoyerEntenteDepuisLien(a0: Parameters<typeof _envoyerEntenteDepuisLien>[0], a1: Parameters<typeof _envoyerEntenteDepuisLien>[1]): Promise<ResultatEnvoi> {
  return dansOrgDeLigne("Referrer", "id", a0, () => _envoyerEntenteDepuisLien(a0, a1), () => ({ ok: false as const, erreur: MESSAGE_INDISPONIBLE }));
}
