/**
 * L4-04 — Textos modèles proposés après un appel manqué (« Pas répondu ») ou un client absent au RDV.
 * Module NEUTRE (sans base ni réseau) : utilisé par la fenêtre « Résultat de l'appel » dans le navigateur.
 *
 * Règles : JAMAIS de montant dans un texto (testé) ; signé de l'entreprise (« Exemple ») ; rien d'automatique : une personne
 * relit le texte, peut le modifier, et clique. Après 20 h (ou avant 8 h), le texto est planifié à 9 h au lieu de partir.
 * L'envoi passe par les actions existantes (conversations.sendLeadMessage / conversations.planifierEnvoi), donc par la
 * garde d'envoi (désabonnement, prix, lead archivé).
 */
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { textoPermisMaintenant } from "@/lib/heures-silence";

/** Délai sans nouveau texto proposé après un texto déjà parti (un canal à la fois). */
export const DELAI_ENTRE_TEXTOS_MS = 24 * 3600_000;

/** Premier mot du nom du contact (« Jean » pour « Jean Tremblay ») ; vide si inconnu. */
export function prenomDe(nom: string | null | undefined): string {
  return (nom ?? "").trim().split(/\s+/)[0] ?? "";
}

function bonjour(prenom: string): string {
  return prenom ? `Bonjour ${prenom}` : "Bonjour";
}

function signer(signature: string | null | undefined): string {
  return ` — ${signature?.trim() || "Exemple"}`;
}

/** « J'ai essayé de vous joindre » (après « Pas répondu »). */
export function texteEssaiAppel(p: { prenom?: string | null; typeTravaux?: string | null; signature?: string | null }): string {
  const type = p.typeTravaux?.trim().toLocaleLowerCase("fr-CA");
  const sujet = type ? `au sujet de votre projet de ${type}` : "au sujet de votre projet";
  return `${bonjour(p.prenom?.trim() ?? "")}, j'ai essayé de vous joindre ${sujet}. Quel moment vous convient pour un court appel ?${signer(p.signature)}`;
}

/** Texto de reprise après un client absent au rendez-vous. */
export function texteRepriseRdv(p: { prenom?: string | null; signature?: string | null }): string {
  return `${bonjour(p.prenom?.trim() ?? "")}, nous avions rendez-vous et je n'ai pas réussi à vous joindre. Quel autre moment vous conviendrait ?${signer(p.signature)}`;
}

/** Peut-on proposer un texto ? Pas si le lead est désabonné, sans téléphone, ou si un texto est parti depuis moins de 24 h. */
export function peutProposerTexto(p: { optOut: boolean; aTelephone: boolean; dernierTextoSortant?: string | null }, maintenant = new Date()): boolean {
  if (p.optOut || !p.aTelephone) return false;
  if (p.dernierTextoSortant) {
    const t = new Date(p.dernierTextoSortant).getTime();
    if (!Number.isNaN(t) && maintenant.getTime() - t < DELAI_ENTRE_TEXTOS_MS) return false;
  }
  return true;
}

/** Le texto peut-il partir tout de suite (entre 8 h et 20 h, heure de Québec) ? Sinon : « Planifier à 9 h ». */
export function textoPartMaintenant(maintenant = new Date()): boolean {
  return textoPermisMaintenant(maintenant);
}

const deux = (n: number) => String(n).padStart(2, "0");

/** Prochain 9 h (heure de Québec, « AAAA-MM-JJT09:00 ») : ce matin s'il n'est pas 9 h, sinon demain. */
export function prochainNeufHeures(maintenant = new Date()): { quand: string; demain: boolean } {
  const p = partiesQuebec(maintenant);
  const demain = p.heure >= 9;
  const j = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + (demain ? 1 : 0), 12));
  return { quand: `${j.getUTCFullYear()}-${deux(j.getUTCMonth() + 1)}-${deux(j.getUTCDate())}T09:00`, demain };
}
