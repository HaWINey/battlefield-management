/**
 * Refus de la garde d'envoi (L1-01) — module SANS dépendance (importé par le répartiteur des jobs, lib/jobs/executer.ts).
 *
 * Un refus est DÉFINITIF : le répartiteur ne réessaie pas et n'alerte pas l'admin comme pour un bogue (journal seulement).
 */

export type RaisonRefus = "DESABONNE" | "PRIX" | "LEAD_ARCHIVE";
export type CanalGarde = "SMS" | "COURRIEL";

const MESSAGES: Record<RaisonRefus, Record<CanalGarde, string>> = {
  DESABONNE: {
    SMS: "Envoi refusé : ce numéro s'est désabonné des textos (STOP). Rien n'a été envoyé.",
    COURRIEL: "Envoi refusé : cette adresse s'est désabonnée des courriels. Rien n'a été envoyé.",
  },
  PRIX: {
    SMS: "Envoi refusé : le texto contient un prix (jamais de prix dans un texto). Rien n'a été envoyé.",
    COURRIEL: "Envoi refusé : le courriel contient un prix (permis seulement dans la confirmation de signature, la facture et le reçu). Rien n'a été envoyé.",
  },
  LEAD_ARCHIVE: {
    SMS: "Envoi automatique refusé : le lead est archivé. Rien n'a été envoyé.",
    COURRIEL: "Envoi automatique refusé : le lead est archivé. Rien n'a été envoyé.",
  },
};

/** Message en clair d'un refus (montré à l'utilisateur, au connecteur Claude, dans le journal du job). */
export function messageRefus(raison: RaisonRefus, canal: CanalGarde): string {
  return MESSAGES[raison][canal];
}

export class EnvoiRefuse extends Error {
  readonly code = "ENVOI_REFUSE";
  constructor(
    readonly raison: RaisonRefus,
    readonly canal: CanalGarde,
    message: string = messageRefus(raison, canal),
  ) {
    super(message);
    this.name = "EnvoiRefuse";
  }
}

/** Vrai pour un refus de la garde (aussi à travers une frontière de module : on regarde le code). */
export function estEnvoiRefuse(e: unknown): e is EnvoiRefuse {
  return e instanceof EnvoiRefuse || (!!e && typeof e === "object" && (e as { code?: unknown }).code === "ENVOI_REFUSE");
}
