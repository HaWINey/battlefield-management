import { prismaPlateforme } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { ORG_OPERATEUR_ID } from "./parametres";
import { hoteDuSite, masquerValeur, normaliserValeurCanal, valeursOperatrice, type TypeCanal } from "./canaux-valeurs";

/**
 * Organisation d'un point d'entrée SANS session et SANS ligne à lire : c'est le CANAL qui la donne (audit
 * « 2e organisation », lot 11, F1). Table CanalEntrant (type, valeur normalisée) → UNE compagnie. La correspondance
 * canal → organisation se fait ICI, et nulle part ailleurs ; les appelants exécutent leur traitement dans
 * avecOrganisation(org, …) ; null = REJET : rien n'est créé, jamais « par défaut chez Exemple ».
 *
 * Canal NON enregistré : voir canalNonEnregistre (semis de l'opératrice ; opératrice dite au journal tant qu'aucune
 * autre compagnie n'a de canal de ce type ; sinon rejet + alerte). Aucune valeur en dur, aucune ligne posée par la
 * migration.
 *
 * LECTURE DE PLATEFORME LÉGITIME : la résolution se fait AVANT de connaître l'organisation (comme la recherche de
 * l'organisation d'une ligne, ligne.ts) ; elle lit donc CanalEntrant par prismaPlateforme (SQL brut, toutes les
 * organisations), en lecture seulement, et ne renvoie qu'un identifiant d'organisation.
 */

interface LigneCanal {
  organizationId: string;
  actif: boolean;
}

/** Ligne enregistrée pour ce canal (valeur déjà normalisée), toutes organisations confondues ; null = aucune. */
async function canalEnregistre(type: TypeCanal, valeur: string): Promise<LigneCanal | null> {
  const r = await prismaPlateforme.$queryRaw<LigneCanal[]>`
    SELECT "organizationId", "actif" FROM "CanalEntrant"
    WHERE "type" = ${type}::"TypeCanalEntrant" AND "valeur" = ${valeur} LIMIT 1`;
  return r[0] ?? null;
}

/** L'opératrice a-t-elle au moins une ligne de ce type ? (fin du semis : seules ses lignes comptent alors). */
async function operatriceAUneLigne(type: TypeCanal): Promise<boolean> {
  const r = await prismaPlateforme.$queryRaw<{ un: number }[]>`
    SELECT 1 AS "un" FROM "CanalEntrant"
    WHERE "type" = ${type}::"TypeCanalEntrant" AND "organizationId" = ${ORG_OPERATEUR_ID} LIMIT 1`;
  return r.length > 0;
}

/**
 * Une AUTRE compagnie que l'opératrice a-t-elle un canal ACTIF de ce type ? (Meta : une liaison de page ACTIVE compte
 * aussi.) Tant que non, un canal inconnu ne peut être destiné qu'à l'opératrice.
 */
async function autreCompagnieACeType(type: TypeCanal): Promise<boolean> {
  const r = await prismaPlateforme.$queryRaw<{ un: number }[]>`
    SELECT 1 AS "un" FROM "CanalEntrant"
    WHERE "type" = ${type}::"TypeCanalEntrant" AND "actif" = true AND "organizationId" <> ${ORG_OPERATEUR_ID} LIMIT 1`;
  if (r.length > 0) return true;
  if (type !== "META_PAGE") return false;
  const l = await prismaPlateforme.$queryRaw<{ un: number }[]>`
    SELECT 1 AS "un" FROM "LiaisonPub"
    WHERE "type" = 'META_PAGE'::"TypeLiaisonPub" AND "etat" = 'ACTIVE'::"EtatLiaisonPub" AND "organizationId" <> ${ORG_OPERATEUR_ID} LIMIT 1`;
  return l.length > 0;
}

/** Valeur montrée au journal : numéro ou id = 4 derniers caractères ; hôte de site en clair. */
const valeurJournal = (type: TypeCanal, v: string) => (type === "SITE_ORIGINE" ? v : masquerValeur(v));
const jourQuebec = () => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/**
 * Canal NON enregistré (tous les types résolus ici sont authentifiés par un secret de l'opératrice : signature Twilio,
 * secret d'intake, jeton ChatbotX, signature de l'app Meta) :
 *  1. valeur de l'intégration de l'opératrice et aucune ligne de ce type pour elle (semis) → l'opératrice ;
 *  2. AUCUNE autre compagnie n'a de canal actif de ce type → l'opératrice, DITE (journal.warn) : comportement
 *     d'avant rendu visible, pour ne perdre aucun texto ni lead tant que Exemple est seule ;
 *  3. sinon → REJET (null) + alerte à la plateforme une fois par valeur et par jour : un message destiné à
 *     quelqu'un se perd, il faut que ça se sache. Jamais « par défaut chez Exemple ».
 */
async function canalNonEnregistre(type: TypeCanal, valeur: string): Promise<string | null> {
  const opLignes = await operatriceAUneLigne(type);
  if (!opLignes && valeursOperatrice(type).includes(valeur)) return ORG_OPERATEUR_ID;
  const v = valeurJournal(type, valeur);
  if (!(await autreCompagnieACeType(type))) {
    journal.warn("[canaux] canal non enregistré attribué à l'opératrice", { type, valeur: v });
    return ORG_OPERATEUR_ID;
  }
  journal.warn("[canaux] canal non enregistré REJETÉ (d'autres compagnies ont des canaux de ce type)", { type, valeur: v });
  const { alerterBug } = await import("@/lib/notify-admin");
  await alerterBug(
    `canal-inconnu:${type}:${v}:${jourQuebec()}`,
    `Message reçu sur un canal ${type} non enregistré (${v}) : rejeté, rien créé. Attribuez-le dans Console → Canaux entrants.`,
  ).catch(() => undefined);
  return null;
}

/**
 * Organisation qui possède ce canal ; null = canal inactif, valeur invalide ou inconnue alors que d'autres compagnies
 * ont des canaux de ce type → l'appelant REJETTE (réponse neutre attendue par le fournisseur) et ne crée rien.
 */
export async function organisationDuCanal(type: TypeCanal, brut: string | null | undefined): Promise<string | null> {
  const valeur = normaliserValeurCanal(type, brut);
  if (!valeur) return null;
  const l = await canalEnregistre(type, valeur);
  if (l) return l.actif ? l.organizationId : null;
  return canalNonEnregistre(type, valeur);
}

/** Journal d'un canal rejeté (valeur masquée : jamais un numéro ou un id en entier). */
export function journaliserCanalInconnu(type: TypeCanal, brut: string | null | undefined, ou: string): void {
  journal.warn(`[canaux] ${ou} : canal ${type} inconnu ou inactif (${brut ? masquerValeur(String(brut).trim()) : "absent"}), rien créé`);
}

/**
 * Site public (formulaire /api/leads/intake, /api/site/collect) : l'hôte du site qui a posté (Origin). Sans hôte
 * (appel machine : n8n, cron, avec INTAKE_SECRET) ou sans requête (visualiseur de Exemple) : l'opératrice — le secret
 * d'intake est celui de Exemple, il ne change pas. Avec un hôte : la compagnie de ce site ; hôte inconnu : voir canalNonEnregistre.
 */
export async function orgDuSiteWeb(): Promise<string>;
export async function orgDuSiteWeb(requete: Request): Promise<string | null>;
export async function orgDuSiteWeb(requete?: Request): Promise<string | null> {
  const hote = requete ? hoteDuSite(requete.headers) : null;
  if (!hote) return ORG_OPERATEUR_ID;
  return organisationDuCanal("SITE_ORIGINE", hote);
}

/** Texto reçu par Twilio : numéro appelé (`To`) → compagnie ; null = numéro inconnu (texto ignoré). */
export async function orgDuNumeroTwilio(numeroAppele: string | null | undefined): Promise<string | null> {
  return organisationDuCanal("TWILIO_NUMERO", numeroAppele);
}

/**
 * Lead Ads de Meta : page Facebook (`page_id`) → organisation. Une page = UNE organisation :
 *  - SANS page_id : null (rejet, plus jamais « par défaut chez Exemple ») ;
 *  - page d'un CanalEntrant : sa compagnie (null si inactif) ;
 *  - page d'une liaison (lot I3, accès partenaire) : son organisation si la liaison est ACTIVE, sinon null ;
 *  - page de Exemple (META_PAGE_ID) : l'opératrice (semis) ; page inconnue : canalNonEnregistre (Exemple dite au journal tant qu'aucune autre compagnie n'a de page, sinon null + alerte).
 */
export async function orgDeLaPageMeta(pageId: string | null | undefined): Promise<string | null> {
  const valeur = normaliserValeurCanal("META_PAGE", pageId);
  if (!valeur) return null;
  const c = await canalEnregistre("META_PAGE", valeur);
  if (c) return c.actif ? c.organizationId : null;
  const { orgDuNumeroActif, numeroDejaLieAilleurs } = await import("@/lib/integrations/liaisons-pub-db");
  const l = await orgDuNumeroActif("META_PAGE", valeur);
  if (l) return l.etat === "ACTIVE" ? l.organizationId : null;
  // Page qui a DÉJÀ été liée à une autre compagnie (liaison retirée, refusée…) : à personne — jamais l'opératrice par défaut.
  if (await numeroDejaLieAilleurs("META_PAGE", valeur)) return null;
  return canalNonEnregistre("META_PAGE", valeur);
}

/**
 * ChatbotX (Messenger / Instagram), appelé avec son jeton (CHATBOT_RDV_TOKEN, détenu par la plateforme) : le compte
 * (espace de travail ChatbotX) est passé dans l'URL du serveur d'outils (`?compte=`) ou l'en-tête `x-chatbotx-compte`.
 * Sans compte : l'opératrice (l'agent de Exemple, configuré avant les comptes). Avec un compte : sa compagnie ; inconnu : voir canalNonEnregistre.
 */
export async function orgDeChatbotX(compte?: string | null): Promise<string | null> {
  if (!compte || !compte.trim()) return ORG_OPERATEUR_ID;
  return organisationDuCanal("CHATBOTX_COMPTE", compte);
}
