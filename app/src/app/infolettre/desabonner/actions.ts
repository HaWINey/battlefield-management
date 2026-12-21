"use server";
import { annulerDesabonnementParLien, desabonnerParLien, type ResultatDesabonnement } from "@/lib/infolettre/desabonner";

/**
 * Page publique de désabonnement (L1-10), sans session : le lien signé HMAC est l'autorisation (vérifié dans
 * lib/infolettre/desabonner.ts). Page exclue du MCP (pont/exclusions.ts : « app/infolettre/ »).
 */
export async function confirmerDesabonnement(type: string, id: string, sig: string): Promise<ResultatDesabonnement> {
  return desabonnerParLien(type, id, sig, "page");
}

/** « Annuler » : permis 10 minutes après le désabonnement fait par ce lien (clic par erreur). */
export async function annulerDesabonnement(type: string, id: string, sig: string): Promise<ResultatDesabonnement> {
  return annulerDesabonnementParLien(type, id, sig);
}
