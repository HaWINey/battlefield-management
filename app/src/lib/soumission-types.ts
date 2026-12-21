/**
 * Type de soumission (gabarit du document PDF/DOCX de la Soumission IA).
 * Module neutre : importé par le formulaire client, les actions serveur,
 * les générateurs PDF/DOCX et la page publique de signature.
 *
 * NULL en base = EXTERIEUR (soumissions d'avant le 2026-10-15) : le gabarit
 * extérieur doit rester IDENTIQUE à celui d'avant (textes recopiés tels quels).
 */

export const TYPES_SOUMISSION = ["EXTERIEUR", "RENOVATION_INTERIEURE"] as const;
export type TypeSoumissionValeur = (typeof TYPES_SOUMISSION)[number];

export const LIBELLE_TYPE_SOUMISSION: Record<TypeSoumissionValeur, string> = {
  EXTERIEUR: "Travaux extérieurs",
  RENOVATION_INTERIEURE: "Rénovation intérieure",
};

/** Valeur stockée (ou absente) → type effectif. NULL / inconnu = EXTERIEUR. */
export function typeEffectif(t: string | null | undefined): TypeSoumissionValeur {
  return t === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
}

export function estTypeSoumission(t: unknown): t is TypeSoumissionValeur {
  return typeof t === "string" && (TYPES_SOUMISSION as readonly string[]).includes(t);
}

export interface GabaritSoumission {
  /** Sous-titre sous le nom de l’entreprise (en-tête PDF/DOCX). */
  sousTitreMarque: string;
  /** Sous-titre de l'en-tête de la page publique de signature. */
  sousTitrePublic: string;
  /** Titre du document. */
  titre: string;
  /** Hypothèses et exclusions en sections numérotées (sinon : sous « Inclusions »). */
  sectionsHypothesesExclusions: boolean;
  /** Les options peuvent se poursuivre sur la page suivante (PDF). */
  optionsSecables: boolean;
  /**
   * Étapes affichées au client. Rénovation : non (elles répètent la description) — elles
   * restent en base et dans le CRM. Repli : une option SANS description montre ses étapes.
   */
  etapesDansDocument: boolean;
  /** Inclusions génériques en une seule ligne sous les options (sinon : section à puces). */
  inclusionsEnLigne: boolean;
  /** Encadré de tête (montant, acompte, durée, début probable, validité) + durée par option + échéancier. */
  encadreTete: boolean;
  /** Phrase d'introduction de la section Exclusions (null = aucune). */
  introExclusions: string | null;
  hypothesesParDefaut: string[];
  exclusionsParDefaut: string[];
}

export const GABARITS: Record<TypeSoumissionValeur, GabaritSoumission> = {
  EXTERIEUR: {
    sousTitreMarque: "Pavé · Aménagement · Drainage",
    sousTitrePublic: "Aménagement · Excavation · Pavage",
    titre: "Soumission de travaux extérieurs",
    sectionsHypothesesExclusions: false,
    optionsSecables: false,
    etapesDansDocument: true,
    inclusionsEnLigne: false,
    encadreTete: false,
    introExclusions: null,
    hypothesesParDefaut: [],
    exclusionsParDefaut: [],
  },
  RENOVATION_INTERIEURE: {
    sousTitreMarque: "Cuisine · Salle de bain · Rénovation",
    sousTitrePublic: "Cuisine · Salle de bain · Rénovation",
    titre: "Soumission de rénovation intérieure",
    sectionsHypothesesExclusions: true,
    optionsSecables: true,
    etapesDansDocument: false,
    inclusionsEnLigne: true,
    encadreTete: true,
    introExclusions:
      "Les éléments suivants ne sont pas inclus. S'ils sont découverts pendant les travaux, ils vous seront expliqués et facturés en extra seulement avec votre accord :",
    hypothesesParDefaut: [
      "Les prix sont établis selon l'état visible des lieux lors de la visite ; l'intérieur des murs, planchers et plafonds n'a pas été ouvert.",
      "Les mesures seront confirmées sur place avant la commande des matériaux (armoires, comptoir, céramique).",
      "La structure, la plomberie et l'électricité existantes sont présumées conformes et en bon état.",
    ],
    exclusionsParDefaut: [
      "Présence d'amiante (plâtre, tuiles, isolant, colles) — analyse et retrait par une firme spécialisée",
      "Mise à niveau du panneau ou de l'entrée électrique",
      "Pourriture ou moisissure cachée (structure, sous-plancher, murs)",
      "Remplacement de vieille tuyauterie (plomb, acier galvanisé, fonte) au-delà des raccordements prévus",
    ],
  },
};

export const MAX_LIGNES_LISTE = 20;
export const MAX_CARACTERES_LIGNE = 500;

// Mots qui trahissent un coût interne : jamais dans un texte lu par le client.
const MOTS_INTERDITS = /\b(couts?|marges?|markups?|multiplicateurs?)\b/;

const sansAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// La recherche se fait sans accents ; le message, lui, cite le mot correctement accentué.
const MOT_AFFICHE: Record<string, string> = { cout: "coût", couts: "coûts" };

/** Textarea (une ligne par élément) → liste nettoyée. */
export function lignesDepuisTexte(texte: string): string[] {
  return texte.split("\n").map((l) => l.trim()).filter(Boolean);
}

/**
 * Vérifie une liste visible par le client (hypothèses, exclusions).
 * Bloque : coût / marge / markup / multiplicateur, trop de lignes, ligne trop longue.
 * Avertit sans bloquer : présence de « $ » (un montant peut être légitime).
 */
export function verifierListeClient(
  nom: string,
  lignes: string[],
): { erreur: string | null; avertissements: string[] } {
  if (lignes.length > MAX_LIGNES_LISTE) {
    return { erreur: `${nom} : ${MAX_LIGNES_LISTE} lignes au maximum (${lignes.length} reçues).`, avertissements: [] };
  }
  const avertissements: string[] = [];
  for (const [i, l] of lignes.entries()) {
    if (l.length > MAX_CARACTERES_LIGNE) {
      return { erreur: `${nom}, ligne ${i + 1} : ${MAX_CARACTERES_LIGNE} caractères au maximum.`, avertissements: [] };
    }
    const mot = sansAccents(l).match(MOTS_INTERDITS);
    if (mot) {
      return {
        erreur: `${nom}, ligne ${i + 1} : le mot « ${MOT_AFFICHE[mot[1]] ?? mot[1]} » est refusé — ce texte est lu par le client et ne doit jamais révéler un coût interne.`,
        avertissements: [],
      };
    }
    if (l.includes("$")) {
      avertissements.push(`${nom}, ligne ${i + 1} : contient un montant ($) — ce texte est visible par le client.`);
    }
  }
  return { erreur: null, avertissements };
}

/** Inclusions en une ligne : « Inclus dans chaque option : main-d'œuvre, matériaux, nettoyage. » */
export function ligneInclusions(inclusions: string[]): string | null {
  const items = inclusions
    .map((i) => i.trim().replace(/[.;]+$/, ""))
    .filter(Boolean)
    // Minuscule initiale, sauf sigle (« TPS », « RBQ »…)
    .map((i) => (/^[A-ZÀ-Ü]{2,}\b/.test(i) ? i : i.charAt(0).toLowerCase() + i.slice(1)));
  if (!items.length) return null;
  // Virgules seulement : les éléments contiennent déjà des « et » (« transport et livraison »).
  return `Inclus dans chaque option : ${items.join(", ")}.`;
}
