/**
 * Données de l'aperçu d'envoi d'une soumission (serveur) : mêmes destinataires et même texte que l'envoi réel
 * (lib/send-quote-core.ts : destinatairesEnvoi, courrielSoumission, textoSoumission, publicSignUrl).
 */
import { publicSignUrl } from "@/lib/public-link";
import { courrielSoumission, textoSoumission } from "@/lib/soumission-courriel";
import { destinatairesEnvoi, type DevisPourEnvoi } from "@/lib/soumission-envoi-apercu";
import { getIdentite } from "@/lib/organisation/parametres";
import type { DonneesApercuEnvoi } from "./apercu-envoi";

export async function donneesApercuEnvoi(quote: DevisPourEnvoi & { id: string; numero: string }): Promise<DonneesApercuEnvoi> {
  const { destNom, prenom, email, phone } = destinatairesEnvoi(quote);
  const identite = await getIdentite();
  const lien = publicSignUrl(quote.id);
  const { sujet, html } = courrielSoumission(identite, { numero: quote.numero, destNom, lien });
  return {
    email,
    phone,
    sujet,
    html,
    texto: textoSoumission(identite, { prenom, numero: quote.numero, lien, aussiParCourriel: email }),
    textoSansCourriel: textoSoumission(identite, { prenom, numero: quote.numero, lien, aussiParCourriel: null }),
    lien,
  };
}
