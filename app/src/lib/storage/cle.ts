import path from "node:path";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/**
 * Clés du stockage = noms internes des fichiers, relatifs à la racine des téléversements
 * (« uuid.png », « rendus-ia/<uuid>.jpg », « visualiseur/<id>/apres.jpg », « .thumbs/… »).
 * Une clé ne peut JAMAIS sortir de la racine : pas de « .. », pas de chemin absolu, pas de « \ »,
 * pas de segment vide, pas d'octet nul. Une clé refusée lève CleInvalide (rien n'est lu ni écrit).
 */
export class CleInvalide extends Error {
  constructor(cle: unknown) {
    super(`Clé de stockage invalide : ${JSON.stringify(String(cle)).slice(0, 120)}`);
    this.name = "CleInvalide";
  }
}

const LONGUEUR_MAX = 1024;

/** Valide une clé et la renvoie telle quelle (aucune réécriture silencieuse). */
export function normaliserCle(cle: string): string {
  if (typeof cle !== "string" || cle.length === 0 || cle.length > LONGUEUR_MAX) throw new CleInvalide(cle);
  if (cle.includes("\0") || cle.includes("\\") || cle.startsWith("/")) throw new CleInvalide(cle);
  for (const segment of cle.split("/")) {
    if (segment === "" || segment === "." || segment === "..") throw new CleInvalide(cle);
  }
  return cle;
}

// ─── Rangement par organisation (étape 7 R7, module 13) ────────────────────────────────────────
//
// Toute clé d'une organisation NON opératrice commence par « <organizationId>/ » (« cxyz…/uuid.png »,
// « cxyz…/rendus-ia/uuid.jpg », « cxyz…/.thumbs/… »). L'organisation opératrice (Exemple) garde EXACTEMENT
// ses chemins (racine, aucun préfixe) : rien n'est déplacé ni renommé (décision : docs/plan/DECISIONS.md).
// Un identifiant d'organisation se reconnaît à sa forme (cuid de Prisma, ou « org_… » des tests) ; aucun
// sous-dossier interne (rendus-ia, visualiseur, .thumbs, .affichage) ni aucun nom de Exemple n'a cette forme
// en PREMIER segment d'une clé à plusieurs segments.

/** Accès refusé : la clé appartient à une autre organisation (rien n'est lu ni écrit). */
export class AccesCleRefuse extends Error {
  readonly code = "EACCES";
  constructor(cle: unknown) {
    super(`Clé de stockage d'une autre organisation : ${JSON.stringify(String(cle)).slice(0, 120)}`);
    this.name = "AccesCleRefuse";
  }
}

const MOTIF_ID_ORGANISATION = /^(c[a-z0-9]{20,31}|org_[a-z0-9_]{1,60})$/;

/** Vrai si le segment a la forme d'un identifiant d'organisation. */
export function estIdOrganisation(segment: string): boolean {
  return MOTIF_ID_ORGANISATION.test(segment);
}

/** Préfixe des clés d'une organisation : "" pour l'opératrice (Exemple, inchangée), « <id>/ » sinon. */
export function prefixeOrganisation(orgId: string): string {
  if (orgId === ORG_OPERATEUR_ID) return "";
  if (typeof orgId !== "string" || !estIdOrganisation(orgId)) throw new CleInvalide(orgId);
  return `${orgId}/`;
}

/**
 * Organisation propriétaire d'une clé : l'identifiant de son premier segment s'il en a la forme (et que la
 * clé a au moins deux segments), sinon null = espace de l'opératrice (racine, chemins historiques de Exemple).
 */
export function organisationDeCle(cle: string): string | null {
  const i = cle.indexOf("/");
  if (i <= 0) return null;
  const premier = cle.slice(0, i);
  return premier !== ORG_OPERATEUR_ID && estIdOrganisation(premier) ? premier : null;
}

/** Organisation dans l'espace de laquelle une clé est rangée (sans préfixe : l'opératrice). */
export function organisationProprietaire(cle: string): string {
  return organisationDeCle(cle) ?? ORG_OPERATEUR_ID;
}

/** Préfixe porté par une clé (« <id>/ » ou ""), pour ranger un dérivé (miniature, JPEG d'un HEIC) au même endroit. */
export function prefixeDeCle(cle: string): string {
  const org = organisationDeCle(cle);
  return org ? `${org}/` : "";
}

/**
 * Clé d'une organisation : préfixe de l'organisation + clé relative (validée). Une clé relative qui porte
 * déjà un préfixe d'organisation est refusée (jamais de double préfixe, jamais d'écriture chez une autre).
 */
export function cleOrganisation(orgId: string, cleRelative: string): string {
  normaliserCle(cleRelative);
  if (organisationDeCle(cleRelative)) throw new CleInvalide(cleRelative);
  return normaliserCle(prefixeOrganisation(orgId) + cleRelative);
}

/**
 * La clé appartient-elle à l'organisation ? Opératrice : clés SANS préfixe d'organisation (racine) ;
 * autre organisation : clés sous SON préfixe seulement (ni la racine de Exemple, ni une autre organisation).
 */
export function cleAppartientA(cle: string, orgId: string): boolean {
  const proprietaire = organisationDeCle(cle);
  return orgId === ORG_OPERATEUR_ID ? proprietaire === null : proprietaire === orgId;
}

/** Sous-dossiers où des `Document` sont rangés (un seul niveau) : lib/leads/pieces-client.ts. */
const SOUS_DOSSIERS_DOCUMENTS: ReadonlySet<string> = new Set(["clients-messagerie"]);

/**
 * Clé d'un fichier téléversé à partir du nom interne enregistré en base (Document.cheminFichier,
 * Quote.pdfCustomPath, signaturePath, clockInPhoto…). Même règle qu'avant (`resolveStoredPath`) :
 * on ne garde que le dernier segment, donc « ../../etc/passwd » désigne « passwd » à la racine.
 * Exception (R7) : un nom « <organizationId>/… » garde son préfixe d'organisation, suivi du dernier
 * segment (« <id>/../../x » → « <id>/x » : on reste dans l'espace de cette organisation).
 * Exception (2026-11-27) : « clients-messagerie/<fichier> » (photos envoyées par les clients) garde son sous-dossier.
 */
export function cleTeleversement(nomInterne: string): string {
  const s = String(nomInterne);
  const org = organisationDeCle(s);
  const reste = org ? s.slice(org.length + 1) : s;
  // Sous-dossier CONNU d'un document (liste fermée) : gardé. Sans ça, « clients-messagerie/<uuid>.jpg » était cherché à
  // la racine et les photos envoyées par les clients (textos, Messenger) répondaient « Fichier manquant » (2026-11-27).
  const segments = reste.split("/");
  const sousDossier = segments.length === 2 && SOUS_DOSSIERS_DOCUMENTS.has(segments[0]) ? `${segments[0]}/` : "";
  return normaliserCle(`${org ? `${org}/` : ""}${sousDossier}${path.basename(reste)}`);
}


/** Préfixe de liste : "" (tout) ou une suite de segments valides terminée par « / ». */
export function normaliserPrefixe(prefixe: string): string {
  if (prefixe === "") return "";
  if (!prefixe.endsWith("/")) throw new CleInvalide(prefixe);
  normaliserCle(prefixe.slice(0, -1));
  return prefixe;
}
