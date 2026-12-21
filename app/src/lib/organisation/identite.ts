import type { OrganizationSettings } from "@prisma/client";
import { marqueDepuis, type DonneesBrandKit, type Marque } from "@/lib/marque/marque";

/**
 * Identité d'une entreprise (étape 0 T0.3) — module PUR (aucune dépendance serveur) : dérive les libellés
 * imprimés (PDF, courriels, pages publiques, prompts IA) depuis OrganizationSettings. Lecture en base :
 * lib/organisation/parametres.ts. Aucune valeur propre à Exemple ne doit être codée en dur ailleurs que dans
 * la migration de données (20261115…_organisation) et les tests.
 */
export type ParametresEntreprise = Pick<
  OrganizationSettings,
  | "raisonSociale" | "nomCommercial" | "neq" | "numeroTps" | "numeroTvq" | "licenceRbq" | "adresse" | "ville"
  | "province" | "codePostal" | "telephone" | "telephoneSoumissions" | "courriel" | "siteWeb" | "couleurPrimaire"
  | "signatureCommunications" | "representant" | "piedFacture" | "conditionsPaiementJours" | "debutExercice"
> & Partial<Pick<OrganizationSettings, "logoDocumentId" | "specimenChequeDocumentId" | "interacCourriel" | "interacQuestion" | "interacReponse">>;

export interface Identite {
  nom: string;               // nom commercial, ex. « Toitures Exemple »
  nomMajuscules: string;     // « TOITURES EXEMPLE »
  raisonSociale: string;     // ex. « 1234-5678 Québec inc. »
  /** « Toitures Exemple (1234-5678 Québec inc.) » */
  nomEtRaison: string;
  rbq: string | null;        // « RBQ 1234-5678-01 »
  licenceRbq: string | null; // « 1234-5678-01 »
  telephone: string | null;
  /** Téléphone des soumissions, de la page de signature et de son courriel (repli : telephone). */
  telephoneSoumissions: string | null;
  courriel: string | null;
  site: string | null;       // « exemple.ca » (sans protocole)
  siteUrl: string | null;    // « https://exemple.ca »
  adresseComplete: string | null;
  /** Adresse en deux lignes (en-tête des factures) : rue, puis « Ville, QC G1A 1A1 ». */
  adresseRue: string | null;
  adresseVille: string | null;
  /** Numéros de taxes tels que saisis (null : non inscrit). */
  numeroTps: string | null;
  numeroTvq: string | null;
  /** Logo des paramètres de l'entreprise (Document.id) — repli quand l'image de marque n'en a pas. */
  logoDocumentId: string | null;
  /** Spécimen de chèque (Document.id) imprimé au bas des factures. */
  specimenChequeDocumentId: string | null;
  /** Virement Interac imprimé dans « Comment payer » des factures : courriel (repli : courriel de l'entreprise), question, réponse. */
  interacCourriel: string | null;
  interacQuestion: string | null;
  interacReponse: string | null;
  /** Ville des paramètres (null : inconnue) — consignes d'IA, météo. */
  ville: string | null;
  /** Signature des communications aux clients (repli : nom commercial). */
  signature: string;
  representant: string | null;
  couleurPrimaire: string;
  piedFacture: string | null;
  conditionsPaiementJours: number;
  /** Image de marque résolue (module 13 §7 : couleurs, logos, polices, ton) — lib/marque/marque.ts. */
  marque: Marque;
}

const COULEUR_DEFAUT = "#334155";

/** Territoire de l'opératrice, tel qu'il s'affiche depuis toujours (pages publiques des sous-traitants et fournisseurs). */
export const TERRITOIRE_OPERATRICE = "Québec et Lévis";

/**
 * Territoire affiché sur les pages publiques (« … à Québec et Lévis ») : l'opératrice garde le sien ; une autre
 * organisation, la ville de ses paramètres, sinon rien (null : la mention n'est pas affichée). Audit 2e organisation.
 */
export function territoireDe(i: Pick<Identite, "ville" | "marque">): string | null {
  return i.marque.operatrice ? TERRITOIRE_OPERATRICE : i.ville?.trim() || null;
}

/** Sous-titre du cadre public : « Sous-traitance · Québec et Lévis », ou la rubrique seule sans territoire. */
export const sousTitreTerritoire = (rubrique: string, territoire: string | null): string => (territoire ? `${rubrique} · ${territoire}` : rubrique);

/**
 * `kit` : BrandKit de l'organisation (module 13 ; null = aucun) ; `operatrice` : organisation opératrice (Exemple).
 * Signature : celle du BrandKit, sinon celle des paramètres, sinon le nom commercial.
 */
export function identiteDepuis(p: ParametresEntreprise, kit: DonneesBrandKit | null = null, operatrice = false, organisationId: string | null = null): Identite {
  const site = p.siteWeb ? p.siteWeb.replace(/^https?:\/\//, "").replace(/\/$/, "") : null;
  const adresse = [p.adresse, p.ville && `${p.ville} (${p.province === "QC" ? "Québec" : p.province})`, p.codePostal]
    .filter(Boolean).join(", ");
  return {
    nom: p.nomCommercial,
    nomMajuscules: p.nomCommercial.toLocaleUpperCase("fr-CA"),
    raisonSociale: p.raisonSociale,
    nomEtRaison: p.raisonSociale && p.raisonSociale !== p.nomCommercial ? `${p.nomCommercial} (${p.raisonSociale})` : p.nomCommercial,
    rbq: p.licenceRbq ? `RBQ ${p.licenceRbq}` : null,
    licenceRbq: p.licenceRbq ?? null,
    telephone: p.telephone ?? null,
    telephoneSoumissions: p.telephoneSoumissions ?? p.telephone ?? null,
    courriel: p.courriel ?? null,
    site,
    siteUrl: site ? `https://${site}` : null,
    adresseComplete: adresse || null,
    adresseRue: p.adresse?.trim() || null,
    adresseVille: [[p.ville?.trim(), p.province?.trim()].filter(Boolean).join(", "), p.codePostal?.trim()].filter(Boolean).join(" ") || null,
    numeroTps: p.numeroTps?.trim() || null,
    numeroTvq: p.numeroTvq?.trim() || null,
    logoDocumentId: p.logoDocumentId ?? null,
    specimenChequeDocumentId: p.specimenChequeDocumentId ?? null,
    interacCourriel: p.interacCourriel?.trim() || p.courriel?.trim() || null,
    interacQuestion: p.interacQuestion?.trim() || null,
    interacReponse: p.interacReponse?.trim() || null,
    ville: p.ville?.trim() || null,
    signature: kit?.signatureCourriel?.trim() || p.signatureCommunications || p.nomCommercial,
    representant: p.representant ?? null,
    couleurPrimaire: p.couleurPrimaire || COULEUR_DEFAUT,
    piedFacture: p.piedFacture ?? null,
    conditionsPaiementJours: p.conditionsPaiementJours,
    marque: marqueDepuis(kit, { operatrice, couleurParametres: p.couleurPrimaire, organisationId }),
  };
}

/**
 * Téléphone nord-américain (10 chiffres, « 1 » initial toléré) au format voulu : « 418 555-0100 » (espace) ou
 * « 418-555-0100 » (tiret). Autre format : rendu tel quel. Absent : chaîne vide.
 */
export function telephoneFormate(t: string | null | undefined, separateur: " " | "-" = " "): string {
  if (!t) return "";
  const c = t.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return c.length === 10 ? `${c.slice(0, 3)}${separateur}${c.slice(3, 6)}-${c.slice(6)}` : t;
}

/** Lien « tel: » (E.164 pour un numéro nord-américain). */
export function lienTelephone(t: string | null | undefined): string {
  const c = (t ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return c.length === 10 ? `tel:+1${c}` : `tel:${c}`;
}
