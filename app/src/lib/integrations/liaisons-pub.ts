/**
 * Lots I4 (Google Ads) / I3 (Meta) — comptes pub des entreprises par ACCÈS PARTENAIRE. Description PURE (aucune
 * dépendance serveur : page, actions, console et tests). Stockage : table LiaisonPub (./liaisons-pub-db.ts) ;
 * appels Google / Meta : ./acces-pub.ts.
 *
 * Principe (décision de l'admin, 2026-11-20) : pas d'OAuth par entreprise. L'entreprise donne accès à SON compte à la
 * plateforme (Google : compte lié sous le MCC de Battlefield ; Meta : Business Manager de Battlefield ajouté comme
 * partenaire), puis DEMANDE la liaison dans Réglages → Intégrations. L'opératrice l'APPROUVE dans la console avant
 * que quoi que ce soit soit lu (ou que l'invitation Google parte). Le CRM lit ensuite avec les accès de la plateforme,
 * SEULEMENT les numéros d'une liaison ACTIVE de l'entreprise. Un numéro n'appartient qu'à une entreprise.
 */
import type { EtatLiaisonPub, TypeLiaisonPub } from "@prisma/client";

export type { EtatLiaisonPub, TypeLiaisonPub };
export type PlateformeLiaison = "google_ads" | "meta";

export const TYPES_LIAISON: readonly TypeLiaisonPub[] = ["GOOGLE_ADS_CLIENT", "META_COMPTE_PUB", "META_PAGE", "META_PIXEL"];

export interface DescriptionType {
  plateforme: PlateformeLiaison;
  libelle: string;
  /** Libellé du champ du formulaire de demande. */
  champ: string;
  aide: string;
}

export const DESCRIPTION_TYPE: Record<TypeLiaisonPub, DescriptionType> = {
  GOOGLE_ADS_CLIENT: {
    plateforme: "google_ads",
    libelle: "Compte Google Ads",
    champ: "Numéro client Google Ads",
    aide: "10 chiffres, en haut à droite dans Google Ads (ex. 123-456-7890).",
  },
  META_COMPTE_PUB: {
    plateforme: "meta",
    libelle: "Compte publicitaire Meta",
    champ: "Numéro du compte publicitaire",
    aide: "Gestionnaire de publicités → menu des comptes (ex. 1234567890123456, sans « act_ »).",
  },
  META_PAGE: {
    plateforme: "meta",
    libelle: "Page Facebook (Lead Ads)",
    champ: "Numéro de la page Facebook",
    aide: "Page → À propos → Transparence de la page → Numéro de la page.",
  },
  META_PIXEL: {
    plateforme: "meta",
    libelle: "Pixel / jeu de données (conversions)",
    champ: "Numéro du pixel",
    aide: "Gestionnaire d'événements → Sources de données → numéro sous le nom du pixel.",
  },
};

export const typesDe = (p: PlateformeLiaison): TypeLiaisonPub[] => TYPES_LIAISON.filter((t) => DESCRIPTION_TYPE[t].plateforme === p);

export const LIBELLE_ETAT: Record<EtatLiaisonPub, string> = {
  DEMANDEE: "En attente d'approbation",
  APPROUVEE: "Approuvée — accès pas encore reçu",
  INVITATION_ENVOYEE: "Invitation envoyée — à accepter",
  ACTIVE: "Active",
  REFUSEE: "Refusée",
  RETIREE: "Retirée",
};

/** États où la liaison « vit » : le numéro est réservé à cette entreprise (numeroActif renseigné). */
export const ETATS_VIVANTS: readonly EtatLiaisonPub[] = ["DEMANDEE", "APPROUVEE", "INVITATION_ENVOYEE", "ACTIVE"];
export const estVivante = (e: EtatLiaisonPub): boolean => ETATS_VIVANTS.includes(e);

/** Seul état où le CRM lit le compte (synchro, affichage, Lead Ads, conversions). */
export const estLisible = (e: EtatLiaisonPub): boolean => e === "ACTIVE";

/** Transitions permises par la console (opératrice) et par l'entreprise. */
export const peutApprouver = (e: EtatLiaisonPub): boolean => e === "DEMANDEE";
export const peutRefuser = (e: EtatLiaisonPub): boolean => e === "DEMANDEE" || e === "APPROUVEE" || e === "INVITATION_ENVOYEE";
export const peutRetirer = (e: EtatLiaisonPub): boolean => estVivante(e);
/** « Vérifier » (lecture chez Google / Meta) : seulement après l'approbation. */
export const peutVerifier = (e: EtatLiaisonPub): boolean => e === "APPROUVEE" || e === "INVITATION_ENVOYEE" || e === "ACTIVE";

/**
 * Numéro normalisé, ou une erreur à montrer. Google : 10 chiffres (tirets et espaces ignorés). Meta : chiffres
 * seulement (5 à 20), « act_ » retiré pour un compte publicitaire.
 */
export function normaliserNumero(type: TypeLiaisonPub, saisie: string): { ok: true; numero: string } | { ok: false; error: string } {
  let v = (saisie ?? "").trim();
  if (!v) return { ok: false, error: `${DESCRIPTION_TYPE[type].champ} : requis.` };
  if (type === "META_COMPTE_PUB") v = v.replace(/^act_/i, "");
  if (type === "GOOGLE_ADS_CLIENT") {
    v = v.replace(/[\s-]/g, "");
    if (!/^\d{10}$/.test(v)) return { ok: false, error: "Numéro client Google Ads : 10 chiffres (ex. 123-456-7890)." };
    return { ok: true, numero: v };
  }
  if (!/^\d{5,20}$/.test(v)) return { ok: false, error: `${DESCRIPTION_TYPE[type].champ} : chiffres seulement.` };
  return { ok: true, numero: v };
}

/** Affichage : Google « 123-456-7890 », Meta compte pub « act_123… », autres tels quels. */
export function numeroAffiche(type: TypeLiaisonPub, numero: string): string {
  if (type === "GOOGLE_ADS_CLIENT" && /^\d{10}$/.test(numero)) return `${numero.slice(0, 3)}-${numero.slice(3, 6)}-${numero.slice(6)}`;
  if (type === "META_COMPTE_PUB") return `act_${numero}`;
  return numero;
}

const chiffres = (v: string | undefined): string => (v ?? "").replace(/^act_/i, "").replace(/\D/g, "");

/**
 * Numéros RÉSERVÉS à la plateforme et à l'opératrice (Exemple, .env) : aucune entreprise ne peut les demander.
 * Google : compte de Exemple ET le MCC lui-même ; Meta : compte pub, page et pixel de Exemple.
 */
export function numerosReserves(env: Record<string, string | undefined>): Record<TypeLiaisonPub, string[]> {
  const n = (...vals: (string | undefined)[]) => vals.map(chiffres).filter(Boolean);
  return {
    GOOGLE_ADS_CLIENT: n(env.GOOGLE_ADS_CUSTOMER_ID, env.GOOGLE_ADS_LOGIN_CUSTOMER_ID),
    META_COMPTE_PUB: n(env.META_AD_ACCOUNT_ID),
    META_PAGE: n(env.META_PAGE_ID),
    META_PIXEL: n(env.META_PIXEL_ID),
  };
}

export const estReserve = (type: TypeLiaisonPub, numero: string, env: Record<string, string | undefined>): boolean =>
  numerosReserves(env)[type].includes(numero);

/** Numéros lisibles d'une entreprise (liaisons ACTIVE seulement), par type. */
export interface NumerosPub {
  googleCustomerId?: string;
  metaAdAccountId?: string;
  metaPageId?: string;
  metaPixelId?: string;
}

export function numerosLisibles(liaisons: { type: TypeLiaisonPub; numero: string; etat: EtatLiaisonPub }[]): NumerosPub {
  const out: NumerosPub = {};
  for (const l of liaisons) {
    if (!estLisible(l.etat)) continue;
    if (l.type === "GOOGLE_ADS_CLIENT") out.googleCustomerId ??= l.numero;
    else if (l.type === "META_COMPTE_PUB") out.metaAdAccountId ??= l.numero;
    else if (l.type === "META_PAGE") out.metaPageId ??= l.numero;
    else if (l.type === "META_PIXEL") out.metaPixelId ??= l.numero;
  }
  return out;
}

/**
 * Configuration de la plateforme pour l'écran de l'entreprise (AUCUN secret) : identifiants PUBLICS à donner à
 * Google / Meta. null = pas encore configuré (la carte le dit).
 */
export interface ConfigPartenaire {
  /** MCC de la plateforme (ex. 555-000-9876). */
  mccGoogle: string | null;
  nomGestionnaire: string;
  /** ID d'entreprise (Business Manager) de la plateforme chez Meta. */
  businessMeta: string | null;
}

export function configPartenaire(env: Record<string, string | undefined>): ConfigPartenaire {
  const mcc = chiffres(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  return {
    mccGoogle: mcc.length === 10 ? numeroAffiche("GOOGLE_ADS_CLIENT", mcc) : null,
    nomGestionnaire: (env.PLATEFORME_PUB_NOM ?? "").trim() || "Battlefield Management",
    businessMeta: chiffres(env.META_BUSINESS_ID) || null,
  };
}

/** Statut d'une liaison client chez Google (CustomerClientLink.status). */
export type StatutLienGoogle = "ACTIVE" | "PENDING" | "REFUSED" | "CANCELED" | "INACTIVE" | "UNKNOWN" | "UNSPECIFIED";

/** État CRM d'une liaison Google approuvée, selon le statut du lien chez Google (null = inchangé). */
export function etatSelonLienGoogle(statut: StatutLienGoogle | null): EtatLiaisonPub | null {
  if (statut === "ACTIVE") return "ACTIVE";
  if (statut === "PENDING") return "INVITATION_ENVOYEE";
  return null; // refusée / annulée / inactive / absente : l'opératrice décide (renvoyer ou retirer)
}
