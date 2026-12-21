/**
 * Plan 20 étape 3 — catalogue d'une transaction bancaire à partir de sa description (portail bancaire, anglais ou
 * français). Module PUR : aucun accès à la base, testé sur des libellés au format d'un relevé bancaire.
 *
 * Sert à (1) afficher le type de mouvement, (2) trouver la contrepartie (marchand, personne) pour le rapprochement
 * avec les dépenses, paiements et factures déjà saisis, (3) repérer ce qui n'est jamais une dépense (transfert entre
 * comptes, paiement de la carte de crédit).
 */
export const CATEGORIES_BANQUE = [
  "ACHAT", // paiement par carte de débit chez un marchand
  "VIREMENT_ENVOYE", // Interac envoyé à une personne / un fournisseur
  "VIREMENT_RECU", // Interac reçu (souvent un client)
  "PAIEMENT_FACTURE", // paiement de facture par le portail bancaire (fournisseur, gouvernement)
  "PAIEMENT_CARTE", // paiement de la carte de crédit de l'entreprise (jamais une dépense : les achats sont sur la carte)
  "FRAIS_BANCAIRES",
  "DEPOT", // dépôt au comptoir / guichet / mobile / direct
  "RETRAIT", // retrait au guichet / comptoir
  "TRANSFERT_INTERNE", // entre deux comptes de l'entreprise
  "PRELEVEMENT", // débit préautorisé (assurance, télécom, loyer…)
  "PAIE", // paie et remises (portail de paie)
  "GOUVERNEMENT", // Revenu Québec, ARC, CNESST
  "INTERETS",
  "CHEQUE",
  "PERSONNEL", // dépense ou mouvement personnel de l'admin (carte à son nom) : hors comptabilité de l'entreprise
  "AUTRE",
] as const;
export type CategorieBanque = (typeof CATEGORIES_BANQUE)[number];

export const LIBELLE_CATEGORIE: Record<CategorieBanque, string> = {
  ACHAT: "Achat",
  VIREMENT_ENVOYE: "Virement envoyé",
  VIREMENT_RECU: "Virement reçu",
  PAIEMENT_FACTURE: "Paiement de facture",
  PAIEMENT_CARTE: "Paiement de la carte de crédit",
  FRAIS_BANCAIRES: "Frais bancaires",
  DEPOT: "Dépôt",
  RETRAIT: "Retrait",
  TRANSFERT_INTERNE: "Transfert entre comptes",
  PRELEVEMENT: "Prélèvement",
  PAIE: "Paie",
  GOUVERNEMENT: "Gouvernement",
  INTERETS: "Intérêts",
  CHEQUE: "Chèque",
  PERSONNEL: "Personnel (hors entreprise)",
  AUTRE: "Autre",
};

export interface Catalogue {
  categorie: CategorieBanque;
  /** Marchand, personne ou organisme (nettoyé), ou null. */
  contrepartie: string | null;
}

/** « /PUB DU TRACEL » → « PUB DU TRACEL » ; « /Léo Exemple / » → « Léo Exemple ». */
function apresBarre(description: string): string | null {
  const i = description.indexOf("/");
  if (i < 0) return null;
  const t = description.slice(i + 1).replace(/\/+\s*$/, "").replace(/\s+/g, " ").trim();
  return t || null;
}

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Organismes publics : un paiement vers eux n'est pas une dépense ordinaire (taxes, DAS, cotisations). */
const GOUVERNEMENT = /revenu quebec|rev\.? ?que|rq-|arc\b|cra\b|agence du revenu|receveur general|cnesst|gouv|government|ministere/;
const CARTE_CREDIT = /visa desjardins|visa affaires|mastercard|carte de credit|credit card/;
const PAIE = /employeur d|paie\b|payroll|salaire|desjardins paie/;

/**
 * Relevé de carte de crédit : libellé = « MARCHAND VILLE PROV », sans « Purchase ». Toute sortie
 * chez un marchand est un achat ; les lignes propres à la carte (paiement reçu, intérêts, remise) sont reconnues.
 */
function cataloguerCarte(brut: string, d: string, sortie: boolean): Catalogue {
  if (/paiement recu|payment received|merci|thank you/.test(d)) return { categorie: "PAIEMENT_CARTE", contrepartie: null };
  if (/frais (d')?interet|interest charge|^interets?\b/.test(d)) return { categorie: "INTERETS", contrepartie: null };
  if (/remise en argent|cash ?back|programme de recompense/.test(d)) return { categorie: "INTERETS", contrepartie: null };
  if (/guichet|avance de fonds|cash advance/.test(d)) return { categorie: "RETRAIT", contrepartie: null };
  if (/frais annuels|annual fee|frais de transaction|frais de conversion/.test(d)) return { categorie: "FRAIS_BANCAIRES", contrepartie: null };
  const marchand = brut.replace(/\s+[A-Z]{2,3}$/, "").trim() || null; // sans la province / le pays
  return { categorie: sortie ? "ACHAT" : "AUTRE", contrepartie: marchand }; // entrée chez un marchand = remboursement
}

/**
 * Catalogue une transaction. `montant` signé (+ entrée, − sortie) : sert à trancher les libellés ambigus
 * (« Transfer », « Virement ») et à ne jamais classer une entrée comme un achat. `carte` : relevé de carte de crédit.
 */
export function cataloguer(description: string, montant: number, opts: { carte?: boolean } = {}): Catalogue {
  const brut = (description || "").replace(/\s+/g, " ").trim();
  const d = sansAccents(brut);
  const sortie = montant < 0;
  if (opts.carte) return cataloguerCarte(brut, d, sortie);
  const contrepartie = apresBarre(brut);
  const c = contrepartie ? sansAccents(contrepartie) : "";

  // Virements Interac
  if (/interac/.test(d) && /(e-?transfer|virement)/.test(d)) {
    if (/\b(to|a|vers)\b/.test(d.replace(/e-?transfer|virement|interac/g, " ")) || (sortie && !/\b(from|de)\b/.test(d)))
      return { categorie: "VIREMENT_ENVOYE", contrepartie };
    return { categorie: "VIREMENT_RECU", contrepartie };
  }

  // Paiement de facture par le portail bancaire (dont la carte de crédit et le gouvernement)
  if (/bill payment|paiement de facture|paiement facture/.test(d)) {
    if (CARTE_CREDIT.test(c)) return { categorie: "PAIEMENT_CARTE", contrepartie };
    if (GOUVERNEMENT.test(c)) return { categorie: "GOUVERNEMENT", contrepartie };
    return { categorie: "PAIEMENT_FACTURE", contrepartie };
  }

  if (/service charge|frais (fixes|de service|d'utilisation|mensuels)|frais d utilisation|monthly fee|\bnsf\b|sans provision|overdraft|decouvert|frais\b.*(interac|virement|cheque)/.test(d))
    return { categorie: "FRAIS_BANCAIRES", contrepartie: null };

  if (/\binterest|interets?\b|ristourne|dividend/.test(d)) return { categorie: "INTERETS", contrepartie: null };

  if (PAIE.test(d)) return { categorie: "PAIE", contrepartie: contrepartie ?? "Paie" };

  if (/^(purchase|achat)\b/.test(d) || /\bpos\b|point of sale|point de vente/.test(d)) {
    if (!sortie) return { categorie: "AUTRE", contrepartie }; // remboursement d'achat : à regarder
    return { categorie: "ACHAT", contrepartie };
  }

  if (/pre-?authori[sz]ed|preautorise|prelevement|debit preautorise|pad\b/.test(d)) {
    if (GOUVERNEMENT.test(c || d)) return { categorie: "GOUVERNEMENT", contrepartie };
    return { categorie: sortie ? "PRELEVEMENT" : "DEPOT", contrepartie };
  }

  if (/cheque|chq\b/.test(d)) return { categorie: sortie ? "CHEQUE" : "DEPOT", contrepartie };

  if (/transfer|virement|transfert/.test(d)) {
    if (/between|entre|folio|own account|compte a compte|inter-?comptes?/.test(d)) return { categorie: "TRANSFERT_INTERNE", contrepartie };
    return { categorie: "TRANSFERT_INTERNE", contrepartie };
  }

  if (/\bdeposit|(?<!home )\bdepot\b/.test(d)) {
    if (GOUVERNEMENT.test(c || d)) return { categorie: "GOUVERNEMENT", contrepartie };
    return { categorie: "DEPOT", contrepartie };
  }
  if (/withdrawal|retrait/.test(d)) return { categorie: "RETRAIT", contrepartie };

  if (GOUVERNEMENT.test(d)) return { categorie: "GOUVERNEMENT", contrepartie };

  return { categorie: "AUTRE", contrepartie };
}

/** Catégories qui ne sont JAMAIS une dépense à créer (argent qui change de poche, ou déjà compté ailleurs). */
export const SANS_DEPENSE: ReadonlySet<CategorieBanque> = new Set(["TRANSFERT_INTERNE", "PAIEMENT_CARTE", "DEPOT", "VIREMENT_RECU", "INTERETS", "PERSONNEL"]);

/** Mots vides pour comparer une contrepartie à un nom de fournisseur. */
const VIDES = new Set(["inc", "ltee", "ltd", "enr", "senc", "les", "the", "des", "du", "de", "la", "le", "et", "and", "qc", "quebec", "canada", "store", "magasin"]);

export function motsCles(s: string | null | undefined): string[] {
  if (!s) return [];
  return sansAccents(s).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((m) => m.length >= 3 && !VIDES.has(m) && !/^\d+$/.test(m));
}

/** Ressemblance 0..1 entre une contrepartie de relevé (« BRUNET 5120 ») et un nom du CRM (« Pharmacie Brunet »). */
export function ressemblance(a: string | null | undefined, b: string | null | undefined): number {
  const A = motsCles(a), B = motsCles(b);
  if (!A.length || !B.length) return 0;
  let communs = 0;
  for (const m of A) if (B.some((x) => x === m || (m.length >= 4 && (x.startsWith(m) || m.startsWith(x))))) communs++;
  return communs / Math.min(A.length, B.length);
}
