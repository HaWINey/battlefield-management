/**
 * 1er texto d'Jean à un nouveau lead (site web, formulaire Meta, etc.).
 *
 * Le formulaire 2 étapes du site public (2026-10-31) envoie un `message`
 * structuré, une ligne « Clé : valeur » par réponse :
 *   Intention : CHAUDE | TIÈDE | FROIDE
 *   Services : Cuisine + Terrassement
 *   Début souhaité : D'ici 3 mois
 *   Ville : Lévis
 *   ...
 * On s'en sert pour ne pas redemander ce que le client vient de dire.
 * Convention Exemple : jamais de prix dans un texto.
 */
import type { Identite } from "@/lib/organisation/identite";
import { presentation } from "@/lib/organisation/voix";

import { contientUnPrix } from "@/lib/marketing/publication";
import { nettoyerNonFiable } from "@/lib/securite/non-fiable";

/**
 * Champ libre du formulaire (prénom, type de projet, ville) avant de l'insérer dans un texto :
 * une ligne, invisibles retirés, longueur bornée ; abandonné s'il contient un lien ou un montant en $
 * (texto d'hameçonnage ou prix envoyé du numéro de Exemple — plan de sécurité 2026-11-15).
 */
export function champTexto(v: string | null | undefined, max: number): string {
  const t = nettoyerNonFiable(v ?? "").replace(/[<>{}\[\]]/g, "").replace(/\s+/g, " ").trim();
  if (!t || t.length > max || /https?:|www\.|\.(com|ca|net|org|ly|io)\b/i.test(t) || contientUnPrix(t)) return "";
  return t;
}

export interface DemandeSite {
  intention?: string;
  services: string[];
  debut?: string;
  ville?: string;
  budget?: string;
  etape?: string;
  proprietaire?: string;
  propriete?: string;
  details?: string;
}

/** Lit le message structuré du formulaire du site ; null si ce n'en est pas un. */
export function lireDemandeSite(message?: string | null): DemandeSite | null {
  if (!message || !/^Services\s*:/m.test(message)) return null;
  const champs = new Map<string, string>();
  for (const ligne of message.split(/\r?\n/)) {
    const m = ligne.match(/^([^:]+?)\s*:\s*(.+)$/);
    // « Non précisé » = question laissée vide dans le formulaire : on l'ignore.
    if (m && m[2].trim() && m[2].trim() !== "Non précisé") champs.set(m[1].trim().toLowerCase(), m[2].trim());
  }
  const services = (champs.get("services") ?? "")
    .split("+")
    .map((s) => s.trim())
    .filter(Boolean);
  const demande: DemandeSite = {
    intention: champs.get("intention")?.toUpperCase(),
    services,
    debut: champs.get("début souhaité"),
    ville: champs.get("ville"),
    budget: champs.get("budget"),
    etape: champs.get("étape"),
    proprietaire: champs.get("propriétaire"),
    propriete: champs.get("propriété"),
    details: champs.get("détails"),
  };
  for (const k of Object.keys(demande) as (keyof DemandeSite)[]) if (demande[k] === undefined) delete demande[k];
  return demande;
}

const SERVICE_EN_MOTS: Record<string, string> = {
  cuisine: "votre cuisine",
  "salle de bain": "votre salle de bain",
  // « Terrassement » = valeur du formulaire ; la page vend surtout la restauration de pavé uni.
  terrassement: "votre projet de pavé ou d'aménagement",
  // Services ajoutés au formulaire du site le 2026-11-10 (libellés courts de SERVICE_SHORT, site.js).
  "sous-sol": "votre sous-sol",
  "salon / pièces de vie": "votre salon et vos pièces de vie",
  "autre rénovation": "votre projet de rénovation",
};

/** Question de fin selon le service (UNE seule question : règle d'Jean, voir lead-prompt.ts) : visite (CHAUDE/TIÈDE) ou ouverture (FROIDE). */
const QUESTIONS: Record<string, { visite: string; froide: string }> = {
  cuisine: {
    visite: "Quel moment vous conviendrait pour qu'on passe voir votre cuisine et prendre les mesures?",
    froide: "Qu'est-ce que vous aimeriez changer dans votre cuisine?",
  },
  "salle de bain": {
    visite: "Quel moment vous conviendrait pour qu'on passe voir votre salle de bain et prendre les mesures?",
    froide: "Qu'est-ce que vous aimeriez changer dans votre salle de bain?",
  },
  terrassement: {
    visite: "Quel moment vous conviendrait pour qu'on passe voir votre terrain?",
    froide: "Est-ce pour redonner vie à un pavé existant ou pour un projet neuf?",
  },  "sous-sol": {
    visite: "Quel moment vous conviendrait pour qu'on passe voir votre sous-sol et prendre les mesures?",
    froide: "Qu'est-ce que vous aimeriez aménager dans votre sous-sol?",
  },
  "salon / pièces de vie": {
    visite: "Quel moment vous conviendrait pour qu'on passe voir les pièces et prendre les mesures?",
    froide: "Qu'est-ce que vous aimeriez changer dans ces pièces?",
  },
  "autre rénovation": {
    visite: "Quel moment vous conviendrait pour qu'on passe voir les lieux?",
    froide: "Quelles pièces aimeriez-vous rénover?",
  },
};
const QUESTION_PLUSIEURS = {
  visite: "Quel moment vous conviendrait pour qu'on passe voir le tout chez vous?",
  froide: "Par quel projet aimeriez-vous commencer?",
};

export function questionFinale(services: string[], intention?: string, appel = false): string {
  const q = services.length === 1 ? QUESTIONS[services[0].toLowerCase()] : QUESTION_PLUSIEURS;
  const choix = q ?? { visite: "Quel moment vous conviendrait pour une courte visite chez vous?", froide: "Qu'est-ce que vous aimeriez savoir pour commencer?" };
  // FROIDE = s'informe / pas propriétaire : on ouvre la discussion sans pousser le rendez-vous.
  if (intention === "FROIDE") return choix.froide;
  // Objectif « appel » (2026-11-27) : on ne parle plus de passer chez le client, on propose un court appel.
  return appel ? "Quel moment vous conviendrait pour un court appel, qu'on en discute ensemble?" : choix.visite;
}

/** « Cuisine », « Salle de bain » → « votre cuisine et votre salle de bain ». */
export function servicesEnMots(services: string[]): string {
  const mots = services.map((s) => SERVICE_EN_MOTS[s.toLowerCase()] ?? s.toLowerCase());
  if (mots.length <= 1) return mots[0] ?? "";
  return `${mots.slice(0, -1).join(", ")} et ${mots[mots.length - 1]}`;
}

const DEBUT_EN_MOTS: Record<string, string> = {
  "le plus tôt possible": "le plus tôt possible",
  "d'ici 3 mois": "d'ici 3 mois",
  "dans 3 à 6 mois": "dans 3 à 6 mois",
  "dans plus de 6 mois": "dans plus de 6 mois",
};

/**
 * « Bonjour Julie! 😊 C'est Jean de <entreprise>. » — ouverture commune des premiers textos d'Jean (Exemple).
 * Autre organisation : prénom de son représentant, sinon « Ici l'équipe de <entreprise>. » (lib/organisation/voix.ts).
 */
export function introAssistant(identite: IdentiteMessage, prenom?: string | null): string {
  return prenom ? `Bonjour ${prenom}! 😊 ${presentation(identite)}` : `Bonjour! 😊 ${presentation(identite)}`;
}

type IdentiteMessage = Pick<Identite, "nom" | "representant" | "marque">;

/** Lead d'un formulaire Facebook (Lead Ads) : la pièce et le délai sont déjà connus, et la pub peut être le Programme vitrine. */
export interface OptionsLeadAds {
  leadAds?: boolean;
  /** La pub vue par le client présente le Programme vitrine (« 3 cuisines à tarif réduit »). */
  vitrine?: boolean;
  /** Objectif de l'IA = appel téléphonique (lib/ia-leads/objectif.ts) : la question de fin propose un appel, pas une visite. */
  appel?: boolean;
}

const PIECE_EN_MOTS: Record<string, string> = {
  cuisine: "votre cuisine",
  "salle de bain": "votre salle de bain",
  "salle d'eau": "votre salle d'eau",
};

/**
 * Premier message d'un lead Lead Ads (2026-11-22) : le formulaire a déjà la pièce, le délai et le budget. On ne les
 * redemande pas : on parle de la pièce, du Programme vitrine si la pub le présentait, et on demande CE QUE le client veut
 * changer (une seule question). Jamais le budget.
 */
export function premierMessageLeadAds(identite: IdentiteMessage, prenom: string, piece: string | null, vitrine: boolean): string {
  const intro = introAssistant(identite, prenom);
  const p = (piece ?? "").toLowerCase().trim();
  const pieceMots = PIECE_EN_MOTS[p];
  const merci = pieceMots ? `Merci pour votre demande pour ${pieceMots}!` : "Merci pour votre demande!";
  const programme = vitrine
    ? " Vous avez vu notre Programme vitrine : cet hiver, on choisit 3 cuisines à transformer à tarif réduit, qu'on filme du début à la fin. Je peux tout vous expliquer."
    : "";
  const question = pieceMots
    ? `Qu'est-ce que vous aimeriez changer dans ${pieceMots}?`
    : "Quelles pièces aimeriez-vous transformer, et qu'est-ce que vous aimeriez y changer?";
  return `${intro} ${merci}${programme} ${question}`;
}

export function premierMessage(identite: IdentiteMessage, prenomBrut: string, typeProjetBrut?: string | null, message?: string | null, opts: OptionsLeadAds = {}): string {
  if (opts.leadAds) {
    const t = premierMessageLeadAds(identite, champTexto(prenomBrut, 40), champTexto(typeProjetBrut, 40) || null, Boolean(opts.vitrine));
    if (!contientUnPrix(t)) return t;
  }
  const texte = premierMessageBrut(identite, champTexto(prenomBrut, 40), champTexto(typeProjetBrut, 80), message, Boolean(opts.appel));
  // Filet final, décidé par le code : jamais de prix dans un texto → message générique sans champ libre.
  if (contientUnPrix(texte)) return premierMessageBrut(identite, "", null, null);
  return texte;
}

function premierMessageBrut(identite: IdentiteMessage, prenom: string, typeProjet?: string | null, message?: string | null, appel = false): string {
  const intro = introAssistant(identite, prenom);

  const demande = lireDemandeSite(message);
  if (demande && demande.services.length) {
    const villePropre = champTexto(demande.ville, 40);
    const ville = villePropre ? ` à ${villePropre}` : "";
    const debut = demande.debut ? DEBUT_EN_MOTS[demande.debut.toLowerCase()] : undefined;
    const quand = debut ? ` J'ai bien noté que vous aimeriez commencer ${debut}.` : "";
    const question = questionFinale(demande.services, demande.intention, appel);
    return `${intro} Merci pour votre demande pour ${servicesEnMots(demande.services)}${ville}!${quand} ${question}`;
  }

  if (typeProjet && typeProjet.trim()) {
    return `${intro} J'espère que vous allez bien! Merci pour votre demande pour « ${typeProjet.trim()} », c'est un beau projet ça! Comment je peux vous aider?`;
  }
  if (message && message.trim()) {
    return `${intro} J'espère que vous passez une belle journée! J'ai bien reçu votre message. J'aimerais en savoir un peu plus, quel genre de projet vous avez en tête?`;
  }
  return `${intro} J'espère que vous allez bien! On m'a dit que vous aviez un projet en tête, j'aimerais bien en savoir plus! C'est quoi votre idée?`;
}

/** Score de départ (0-100) selon l'intention calculée par le formulaire du site. */
const SCORE_INTENTION: Record<string, number> = { CHAUDE: 80, "TIÈDE": 50, TIEDE: 50, FROIDE: 20 };

/**
 * Champs de la fiche à pré-remplir depuis le formulaire du site : les clés de
 * qualificationData qu'Jean collecte (lead-ai.ts) pour qu'elle ne les redemande pas,
 * plus les réponses propres au formulaire. null si ce n'est pas un message du site.
 */
export function champsDepuisFormulaire(message?: string | null): {
  city: string | null;
  qualificationScore: number | null;
  qualificationData: Record<string, string | string[]>;
} | null {
  const d = lireDemandeSite(message);
  if (!d) return null;
  const q: Record<string, string | string[]> = { services: d.services, residentiel_commercial: "résidentiel" };
  if (d.intention) q.intention = d.intention;
  if (d.budget) q.budget_approximatif = d.budget;
  if (d.debut) q.echeancier = d.debut;
  if (d.proprietaire) q.proprietaire_terrain = d.proprietaire;
  if (d.etape) q.etape_projet = d.etape;
  if (d.propriete) q.type_propriete = d.propriete;
  if (d.ville) q.ville = d.ville;
  if (d.details) q.details = d.details;
  return {
    city: d.ville ?? null,
    qualificationScore: d.intention ? SCORE_INTENTION[d.intention] ?? null : null,
    qualificationData: q,
  };
}
