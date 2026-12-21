/**
 * Objectif des agents IA qui contactent les nouveaux leads (textos d'Jean ET messages privés de ChatbotX) :
 * réserver une VISITE à domicile, un APPEL de 15 min, ou laisser le client choisir. Module PUR (aucune base) :
 * la lecture du réglage est dans objectif-reglage.ts. Réglages → Disponibilités.
 *
 * 2026-11-27 (L'admin, après la visite de Sophie Essai bookée par l'IA) : « tout le monde, des appels téléphoniques, jamais
 * de rendez-vous ». Le défaut devient l'APPEL et le mode appel est STRICT : l'IA ne réserve jamais de visite, même si le
 * client la demande (la visite se planifie pendant l'appel). L'équipe peut toujours en mettre une à la main.
 */
export type ObjectifIa = "visite" | "appel" | "choix";
export type TypeRdvIa = "visite" | "appel";

export const CLE_OBJECTIF_IA = "ia_leads:objectif";
/** Sans réglage : appel (depuis le 2026-11-27 ; avant : visite). */
export const OBJECTIF_DEFAUT: ObjectifIa = "appel";

export const OBJECTIFS: readonly { id: ObjectifIa; label: string; aide: string }[] = [
  { id: "visite", label: "Visite à domicile", aide: "L'IA propose seulement la visite gratuite. Un appel seulement si le client refuse la visite et le demande lui-même." },
  { id: "appel", label: "Appel téléphonique", aide: "L'IA propose seulement un appel de 15 min et ne réserve jamais de visite : si le client en demande une, elle se planifie pendant l'appel." },
  { id: "choix", label: "Au choix du client", aide: "L'IA propose la visite en premier et offre l'appel si le client préfère en parler d'abord." },
];

export function objectifValide(v: unknown): ObjectifIa | null {
  return v === "visite" || v === "appel" || v === "choix" ? v : null;
}

/** Type du RDV des textos : imposé par l'objectif, sauf « au choix » (ce que le client a choisi, visite par défaut). */
export function typeRdvTexto(objectif: ObjectifIa, choixClient?: unknown): TypeRdvIa {
  if (objectif !== "choix") return objectif;
  return choixClient === "appel" ? "appel" : "visite";
}

/** Consigne ajoutée aux outils de l'agent des messages privés (ChatbotX lit la liste des outils à chaque message). */
export function consigneAgentDm(objectif: ObjectifIa): string {
  switch (objectif) {
    case "visite":
      return "RÉGLAGE DE L'ENTREPRISE (prioritaire sur tes autres instructions) : le but est de réserver une VISITE gratuite à domicile. Quand tu proposes la suite, propose SEULEMENT la visite ; n'offre jamais l'appel toi-même. Utilise type « appel » uniquement si la personne refuse la visite et demande elle-même un appel.";
    case "appel":
      return "RÉGLAGE DE L'ENTREPRISE (prioritaire sur tes autres instructions) : tu réserves SEULEMENT des APPELS téléphoniques d'environ 15 minutes, JAMAIS de visite à domicile. Quand tu proposes la suite, propose SEULEMENT l'appel. Si la personne demande une visite, réponds que ça commence par un court appel et que la visite se planifie pendant l'appel ; ne promets aucune visite et n'en réserve aucune. Le type est toujours « appel ».";
    default:
      return "Propose la visite gratuite à domicile en premier (à privilégier) ; offre l'appel de 15 minutes si la personne préfère en parler d'abord.";
  }
}

/** Rappel joint aux créneaux quand l'agent demande le type que l'objectif ne privilégie pas. */
export function rappelTypeDm(objectif: ObjectifIa, demande: TypeRdvIa): string | null {
  if (objectif === "visite" && demande === "appel") return "Rappel : l'entreprise vise une visite à domicile. Si la personne n'a pas refusé la visite, propose-la plutôt.";
  if (objectif === "appel" && demande === "visite") return "ATTENTION : l'entreprise ne réserve QUE des appels téléphoniques (15 min), jamais de visite. Ces créneaux sont des créneaux d'APPEL : présente-les comme un appel et dis que la visite se planifie pendant l'appel.";
  return null;
}

/**
 * Type réellement réservable par l'agent des messages privés. Objectif « appel » = strict : une visite demandée devient
 * un appel pour les créneaux (avec le rappel ci-dessus) et est REFUSÉE à la réservation (visiteInterdite).
 */
export function typeRdvDm(objectif: ObjectifIa, demande: TypeRdvIa): TypeRdvIa {
  return objectif === "appel" ? "appel" : demande;
}

export function visiteInterdite(objectif: ObjectifIa, demande: TypeRdvIa): boolean {
  return objectif === "appel" && demande === "visite";
}

export const MESSAGE_VISITE_INTERDITE =
  "L'entreprise ne réserve que des APPELS téléphoniques, jamais de visite : rien n'est réservé. Dis au client que ça commence par un court appel (la visite se planifie pendant l'appel), appelle creneaux_disponibles avec type « appel » et propose ces créneaux.";
