/**
 * L7-01 — Source UNIQUE d'un lead et « lead valide » pour la page Rendement (code PUR).
 *
 * Aucune nouvelle attribution : on réutilise celle du calcul unique du coût par lead (lib/marketing/cout-par-lead.ts) —
 * touche retenue (LeadTouche, `sourceDeTouche`) sinon `sourceDuLead` (lib/marketing/entonnoir.ts, mêmes libellés partout
 * dans le CRM). Ajouts de la fiche L7-01 :
 *  - sans touche, le formulaire Lead Ads Meta passe AVANT la visite du site (règle 1 de la fiche ; c'est déjà le cas par
 *    les touches) ;
 *  - « Client répété » : lead d'un client qui avait déjà un projet signé AVANT la création du lead, quand la source serait
 *    sinon vide / non attribuée ou « Référence » (Q3).
 * Écarts assumés avec la fiche (libellés et décision L2A-35 déjà en prod) : « Facebook / Instagram (pub) » pour « Meta
 * (formulaire de pub) », « SoumissionRénovation (achetés) », « Visualiseur IA » ; achat et porte-à-porte gardent toujours
 * leur source, même avec une visite du site reliée.
 *
 * Questions de l'admin NON TRANCHÉES — choix prudents de la fiche, réglables ici :
 *  - Q2 : leads archivés, bidon et prospection (permis, registre RBQ) EXCLUS des chiffres ;
 *  - Q3 : « Client répété » passe AVANT « Référence ».
 */
import { sourceDuLead, type Source } from "@/lib/marketing/entonnoir";
import { SOURCES_PAYANTES, sourceDeTouche } from "@/lib/marketing/cout-par-lead";
import type { ToucheLue } from "@/lib/marketing/touches";
import { raisonBidon, type EntreeBidon } from "@/lib/tableau-bord/bilan-regles";

/** Q2 : exclure les leads archivés (supprimés de la liste). */
export const EXCLURE_ARCHIVES = true;
/** Q2 : exclure les leads bidon (`raisonBidon`, comme le Bilan). */
export const EXCLURE_BIDON = true;
/** Q2 : exclure la prospection (permis de la Ville, registre RBQ : `PAS_PROSPECTION` de cout-par-lead). */
export const EXCLURE_PROSPECTION = true;
/** Q3 : un client déjà servi qui revient compte « Client répété » même si le lead est noté « Référence ». */
export const CLIENT_REPETE_AVANT_REFERENCE = true;

export const CLIENT_REPETE = "Client répété" as const;
export type SourceRendement = Source | typeof CLIENT_REPETE;

export interface EntreeSource {
  /** LeadSource saisi (null = rien). */
  source: string | null;
  /** Formulaire Lead Ads Meta (Lead.metaLeadId ou qualificationData.meta_leadgen_id). */
  metaLeadgen: boolean;
  /** Canal de la visite du site reliée (1re page vue de la session), s'il y en a une. */
  canalSite: string | null;
  /** Touche retenue pour la période (attribution par contact), s'il y en a une. */
  touche?: Pick<ToucheLue, "source" | "canal" | "metaAdId" | "gclid"> | null;
  /** Le client du lead avait déjà un projet signé avant la création du lead (`estClientRepete`). */
  clientRepete: boolean;
}

/** Source unique d'un lead (une seule par lead). */
export function sourceRendement(e: EntreeSource): SourceRendement {
  const brute: Source = e.touche
    ? sourceDeTouche(e.touche, e.canalSite)
    : e.metaLeadgen && e.source !== "SOUMISSION_RENOVATION" && e.source !== "PORTE_A_PORTE"
      ? "Facebook / Instagram (pub)"
      : sourceDuLead({ source: e.source, canalSite: e.canalSite, metaLeadgen: e.metaLeadgen });
  if (e.clientRepete && (brute === "Non attribué" || (CLIENT_REPETE_AVANT_REFERENCE && brute === "Référence"))) return CLIENT_REPETE;
  return brute;
}

/** Client déjà servi : sa première signature (projet signé) précède la création du lead. */
export function estClientRepete(leadCree: Date, premiereSignatureClient: Date | null | undefined): boolean {
  return !!premiereSignatureClient && premiereSignatureClient < leadCree;
}

export interface EntreeValidite extends EntreeBidon {
  archivedAt: Date | null;
  /** Prospect de la prospection (permis, RBQ). */
  prospection: boolean;
}

/** Pourquoi le lead est exclu des chiffres (null = lead valide). */
export function raisonInvalide(l: EntreeValidite): string | null {
  if (EXCLURE_ARCHIVES && l.archivedAt) return "Archivé";
  if (EXCLURE_PROSPECTION && l.prospection) return "Prospection";
  if (EXCLURE_BIDON) {
    const b = raisonBidon(l);
    if (b) return b;
  }
  return null;
}

export const estLeadValide = (l: EntreeValidite): boolean => raisonInvalide(l) === null;

/** Source payante (la dépense s'y impute) : même liste que le calcul unique du coût par lead. */
export const estSourcePayante = (s: SourceRendement): boolean => (SOURCES_PAYANTES as readonly string[]).includes(s);

/** Porte-à-porte : exclu des délais d'appel (le vendeur était devant la personne). */
export const estPorteAPorte = (s: SourceRendement): boolean => s === "Porte-à-porte";
