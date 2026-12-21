import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "./contexte";
import { ORG_OPERATEUR_ID } from "./parametres";
import { exigerOrganisationDisponible, organisationDisponible } from "./statut";

/**
 * Organisation d'une ligne trouvée SANS session (étape 7, lot 4) : pages publiques et portail
 * (partage /partage/<jeton>, activation /portail-activation/<jeton>, page /sous-traitant/<id>/<sig>,
 * réponses des sous-traitants, comptes du portail). C'est la LIGNE qui donne l'organisation, jamais
 * getOrgId() à l'aveugle. SQL brut (la garde exige une organisation pour lire un modèle scopé) sur une
 * colonne unique : table et colonne en liste blanche, valeur paramétrée.
 */
const CLES = {
  PartageFichier: ["id", "jeton"],
  JetonActivation: ["id", "empreinte"],
  SousTraitant: ["id"],
  SousTraitantMessage: ["id", "providerId"],
  Project: ["id"],
  ScheduleTask: ["id"],
  Document: ["id"],
  Folder: ["id"],
  SignalementChantier: ["id"],
  DeclarationAvancement: ["id"],
  ConformiteSousTraitant: ["id"],
  Resource: ["id"],
  TimeClockEntry: ["id"],
  // Lot 5 : soumissions, RDV, partenaires, infolettre, visualiseur, Twilio
  Quote: ["id"],
  Lead: ["id"],
  Client: ["id"],
  Referrer: ["id"],
  ReferrerMessage: ["id", "providerId"],
  EntentePartenaire: ["id"],
  Campagne: ["id"],
  CampagneDestinataire: ["id"],
  Infolettre: ["id"],
  VisualiseurRendu: ["id"],
  // Module 13 R17 : export d'une entreprise (lien signé de son propriétaire, sans session)
  ExportOrganisation: ["id"],
  // Plan 18 T7.3 : carte d'affaires QR publique /v/<slug> (slug unique sur toute la plateforme)
  VendeurPap: ["slug"],
  // Parcours matériaux lot 2 : page d'avis du client /apercu/<id>/<sig>
  PlancheMateriaux: ["id"],
  ConfigurateurPartage: ["id", "token"],
  // Conception 3D de référence /conception/signee/<clé>/<sig> : soumission signée, ou avenant accepté (I6)
  ConfigurateurSignature: ["quoteId", "changeOrderId"],
  // Parcours matériaux lot 4 : page du projet pour le sous-traitant /sous-traitant/projet/<id>/<sig>
  ReponsePrixProjet: ["id"],
  DemandePrixProjet: ["ref"],
  // Vidéothèque (2026-11-30) : page publique de la vidéo envoyée /rencontre/v/<id>/<sig>
  EnvoiVideo: ["id"],
  // API publique /api/v1 : la clé présentée (son empreinte SHA-256, unique) donne l'organisation
  CleApi: ["empreinte"],
  // Vague 18 : widgets de l'écran d'accueil du téléphone /api/widgets/ecran/<jeton> (empreinte SHA-256 du jeton)
  JetonWidget: ["empreinte"],
  // Vague 22 (L5-08) : tablette de pointage /borne (empreintes SHA-256 du jeton d'appareil et du code d'appairage)
  AppareilKiosque: ["jetonHash", "codeHash"],
} as const;
export type Table = keyof typeof CLES;
export type Cle<T extends Table> = (typeof CLES)[T][number];

/** null = ligne inconnue. */
export async function orgDeLigne<T extends Table>(table: T, colonne: Cle<T>, valeur: string): Promise<string | null> {
  if (!(CLES[table] as readonly string[]).includes(colonne)) throw new Error(`orgDeLigne : ${table}.${colonne} non permis`);
  if (!valeur || typeof valeur !== "string") return null;
  const [l] = await prismaPlateforme.$queryRaw<{ organizationId: string }[]>(
    Prisma.sql`SELECT "organizationId" FROM ${Prisma.raw(`"${table}"`)} WHERE ${Prisma.raw(`"${colonne}"`)} = ${valeur} LIMIT 1`,
  );
  return l?.organizationId ?? null;
}

/**
 * Exécute fn dans l'organisation de la ligne (avecOrganisation). Ligne inconnue (lien périmé, adresse au hasard) → fn
 * dans l'organisation OPÉRATRICE, dite explicitement (audit M3 : plus de repli implicite) : fn fait sa propre
 * recherche, ne trouve rien et répond « introuvable » comme avant (comportement inchangé ; la ligne n'existe dans
 * aucune organisation, rien n'est donc lu d'une autre compagnie).
 */
export async function dansOrgDeLigne<T extends Table, R, S = R>(
  table: T,
  colonne: Cle<T>,
  valeur: string,
  fn: () => Promise<R>,
  /**
   * Module 13 R15/R17 : entreprise de la ligne SUSPENDUE ou FERMÉE → ce rendu (page « temporairement indisponible »,
   * réponse 503, résultat d'action) au lieu de fn. Sans lui : OrganisationIndisponible est levée.
   */
  siIndisponible?: () => S | Promise<S>,
): Promise<R | S> {
  const orgId = await orgDeLigne(table, colonne, valeur);
  if (!orgId) return avecOrganisation(ORG_OPERATEUR_ID, fn);
  if (!(await organisationDisponible(orgId))) {
    if (siIndisponible) return siIndisponible();
    await exigerOrganisationDisponible(orgId);
  }
  return avecOrganisation(orgId, fn);
}

/** Client Prisma de l'organisation de la ligne ; null = ligne inconnue. */
export async function prismaDeLigne<T extends Table>(table: T, colonne: Cle<T>, valeur: string): Promise<{ db: PrismaClient; orgId: string } | null> {
  const orgId = await orgDeLigne(table, colonne, valeur);
  return orgId ? { db: prismaPourOrg(prisma, orgId), orgId } : null;
}
