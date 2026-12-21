/**
 * Prix de chaque option sur la page publique de signature : avant taxes, taxes incluses, ou les deux.
 * Module NEUTRE (page publique, formulaire client, réglages, connecteur). Réglage de l'entreprise
 * (OrganizationSettings.affichagePrixOptions, défaut LES_DEUX), remplaçable par soumission (Quote.affichagePrixOptions).
 * Ne change QUE le prix montré à côté de chaque option : ni les taxes, ni le total signé.
 */
import { taxesSur } from "@/lib/soumission-choix";

export const AFFICHAGES_PRIX = ["AVANT_TAXES", "TAXES_INCLUSES", "LES_DEUX"] as const;
export type AffichagePrix = (typeof AFFICHAGES_PRIX)[number];
export const AFFICHAGE_PRIX_DEFAUT: AffichagePrix = "LES_DEUX";

export const LIBELLE_AFFICHAGE_PRIX: Record<AffichagePrix, string> = {
  AVANT_TAXES: "Avant taxes",
  TAXES_INCLUSES: "Taxes incluses",
  LES_DEUX: "Les deux",
};

export const estAffichagePrix = (v: unknown): v is AffichagePrix => typeof v === "string" && (AFFICHAGES_PRIX as readonly string[]).includes(v);

/** Valeur saisie (formulaire, connecteur) : un des trois modes, ou null = réglage de l'entreprise. Autre chose = erreur. */
export function lireAffichagePrix(v: unknown): { valeur: AffichagePrix | null } | { erreur: string } {
  if (v === null || v === undefined) return { valeur: null };
  const t = String(v).trim().toUpperCase();
  if (t === "" || t === "ENTREPRISE" || t === "DEFAUT") return { valeur: null };
  return estAffichagePrix(t) ? { valeur: t } : { erreur: `Affichage du prix des options : ${AFFICHAGES_PRIX.join(", ")} (vide = réglage de l'entreprise).` };
}

/** Mode en vigueur : celui de la soumission s'il est choisi, sinon celui de l'entreprise, sinon LES_DEUX. */
export function affichagePrixEffectif(soumission: unknown, entreprise: unknown): AffichagePrix {
  return estAffichagePrix(soumission) ? soumission : estAffichagePrix(entreprise) ? entreprise : AFFICHAGE_PRIX_DEFAUT;
}

/** « 7 900,00 $ » : espace pour les milliers, virgule décimale, « $ » après le montant. */
export function montantQc(n: number): string {
  return new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(Number.isFinite(n) ? n : 0);
}

export interface PrixOptionAffiche {
  /** Montant en gros. */
  principal: string;
  /** Mention à côté du montant en gros (« avant taxes », « taxes incl. »). */
  mention: string;
  /** Ligne en petit dessous (mode LES_DEUX seulement). */
  secondaire: string | null;
}

/**
 * Ce qui s'affiche pour une option dont le prix AVANT taxes est `ht`. Taxes : TPS 5 % et TVQ 9,975 %, chacune arrondie
 * au cent (taxesSur, la règle de la route de signature).
 */
export function prixOptionAffiche(ht: number, mode: AffichagePrix): PrixOptionAffiche {
  const m = taxesSur(ht);
  if (mode === "AVANT_TAXES") return { principal: montantQc(m.ht), mention: "avant taxes", secondaire: null };
  if (mode === "TAXES_INCLUSES") return { principal: montantQc(m.ttc), mention: "taxes incl.", secondaire: null };
  return { principal: montantQc(m.ht), mention: "avant taxes", secondaire: `${montantQc(m.ttc)} taxes incluses` };
}
