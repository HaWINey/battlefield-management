/**
 * Garde d'envoi UNIQUE (L1-01) : chaque texto (lib/sms.ts) et chaque courriel de la boîte de l'organisation
 * (lib/gmail.ts#sendEmail) passe ici AVANT de partir. Module sans "use server".
 *
 *  - Désabonnement par NUMÉRO et par ADRESSE (table DesabonnementContact, toutes les fiches du même numéro), plus les
 *    anciens drapeaux (Lead.optOut, Client|Referrer|SousTraitant.emailOptOut) ;
 *  - jamais de prix (texto : jamais ; courriel : seulement les gabarits confirmation_signature, facture, recu_paiement) ;
 *  - lead archivé : aucun envoi AUTOMATIQUE (un envoi manuel reste permis).
 *
 * Règles par catégorie : `regleEnvoi` (PURE, testée). Décision D-L1-a (choix prudent en attendant l'admin) : un STOP par
 * texto arrête les textos du numéro ; côté courriel, il arrête seulement la prospection et les relances AUTOMATIQUES
 * (CLIENT_RELATION automatique), jamais le transactionnel.
 *
 * Mise en service en deux temps (réglage `envoi.garde.mode` de l'organisation, sans rebuild) :
 *  - « observation » (DÉFAUT de l'opératrice seulement ; autre compagnie sans réglage = « bloquant ») : rien n'est bloqué, le journal dit « [garde-envoi] aurait refusé … » ;
 *  - « bloquant » : EnvoiRefuse (lib/envoi/erreurs.ts) est levée, rien ne part.
 * Exception : un refus Twilio 21610 (le destinataire a déjà répondu STOP chez Twilio) est toujours un EnvoiRefuse
 * (le texto n'est pas parti de toute façon), voir lib/sms.ts.
 *
 * La catégorie est OBLIGATOIRE (sendText, startChat, sendEmail, orchestrator.sendSms) : chaque appel en passe une
 * littérale, vérifié par lib/envoi/inventaire.test.ts.
 *
 * Mode observation : la garde n'empêche JAMAIS un envoi et ne lève JAMAIS d'erreur, même si sa propre lecture
 * (organisation, mode, base) échoue (try/catch global, journal.warn).
 */
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { journal } from "@/lib/journal";
import { peutContenirMontants, type CourrielTransactionnel } from "@/lib/courriel/transactionnels";
import { contientUnPrix } from "./prix";
import { EnvoiRefuse, messageRefus, type CanalGarde, type RaisonRefus } from "./erreurs";

export { EnvoiRefuse, estEnvoiRefuse, messageRefus, type RaisonRefus, type CanalGarde } from "./erreurs";

/**
 * - CLIENT_RELATION : prospection, relances, IA, message manuel au lead, vidéothèque, avis Google, campagne, infolettre.
 * - CLIENT_TRANSACTION : soumission envoyée, facture, reçu, confirmation de signature, RDV et rappels, avis de travaux,
 *   « en route », avenant, suivi de chantier, certificat. Exempté du désabonnement COURRIEL ; prix permis dans un
 *   COURRIEL seulement avec `gabarit` ∈ confirmation_signature | facture | recu_paiement ; jamais dans un texto.
 * - PARTENAIRE : partenaires, sous-traitants, fournisseurs, entreprises RBQ. Exempté de la règle des prix.
 * - INTERNE : L'admin, employés, alertes, tests. Exempté de tout (liste blanche de fichiers, annexe A du plan).
 * - CONFIRMATION_DESABONNEMENT : l'adieu après un STOP, permis une fois (dans les 15 min du STOP), jamais de prix.
 */
export type CategorieEnvoi =
  | "CLIENT_RELATION"
  | "CLIENT_TRANSACTION"
  | "PARTENAIRE"
  | "INTERNE"
  | "CONFIRMATION_DESABONNEMENT";

export interface ContexteEnvoi {
  categorie: CategorieEnvoi;
  /** Courriel CLIENT_TRANSACTION qui peut contenir un montant : confirmation_signature | facture | recu_paiement. */
  gabarit?: CourrielTransactionnel;
  /** Lead concerné : son désabonnement (optOut) et son archivage sont vérifiés. */
  leadId?: string | null;
  /** Envoi sans humain (job, relance, IA, rappel). Un lead archivé ne reçoit plus d'envoi automatique. */
  automatique?: boolean;
  /** Origine lisible pour le journal (« lead-followup J+4 », « rappel RDV 24 h »…). */
  source?: string;
}

export type ModeGarde = "observation" | "bloquant";
export const CLE_MODE_GARDE = "envoi.garde.mode";
/** Défaut de l'organisation OPÉRATRICE (Exemple) tant que `envoi.garde.mode` n'est pas posé : déploiement en deux temps. */
export const MODE_GARDE_DEFAUT: ModeGarde = "observation";

/**
 * Mode quand l'organisation n'a rien réglé (audit 2e organisation, M16) : « observation » pour l'opératrice seulement ;
 * toute autre compagnie est en « bloquant » (désabonnements, jamais de prix, lead archivé, heures de silence).
 */
export function modeParDefaut(orgId: string | null | undefined): ModeGarde {
  return !orgId || orgId === ORG_OPERATRICE ? MODE_GARDE_DEFAUT : "bloquant";
}
/**
 * = ORG_OPERATEUR_ID (lib/organisation/parametres.ts), recopié ici : la garde est chargée par des tests qui simulent
 * parametres sans cette constante ; l'égalité est vérifiée par garde.test.ts.
 */
const ORG_OPERATRICE = "org_principale";

/** Délai pendant lequel l'adieu (CONFIRMATION_DESABONNEMENT) peut partir après le STOP. */
export const DELAI_ADIEU_MS = 15 * 60_000;

// ── Règles (PURES) ──────────────────────────────────────────────────────────

export interface FaitsEnvoi {
  canal: CanalGarde;
  categorie: CategorieEnvoi;
  gabarit?: string | null;
  automatique: boolean;
  /** SMS : numéro désabonné (table ou lead.optOut). COURRIEL : adresse désabonnée (table ou emailOptOut d'une fiche). */
  desabonne: boolean;
  /** COURRIEL : le client a écrit STOP par texto (lead optOut lié par leadId ou par l'adresse d'un contact). */
  desabonneTexto: boolean;
  /** SMS : le STOP date de moins de DELAI_ADIEU_MS (adieu encore permis). */
  desabonnementRecent: boolean;
  prix: boolean;
  leadArchive: boolean;
}

/** Raison du refus, ou null si l'envoi est permis. Ordre : désabonnement, prix, lead archivé. */
export function regleEnvoi(f: FaitsEnvoi): RaisonRefus | null {
  switch (f.categorie) {
    case "INTERNE":
      return null;
    case "CONFIRMATION_DESABONNEMENT":
      if (f.desabonne && !f.desabonnementRecent) return "DESABONNE";
      return f.prix ? "PRIX" : null;
    case "PARTENAIRE":
      return f.desabonne ? "DESABONNE" : null;
    case "CLIENT_TRANSACTION":
      if (f.canal === "SMS") {
        if (f.desabonne) return "DESABONNE";
        if (f.prix) return "PRIX";
      } else if (f.prix && !(f.gabarit && peutContenirMontants(f.gabarit))) {
        return "PRIX";
      }
      return f.automatique && f.leadArchive ? "LEAD_ARCHIVE" : null;
    case "CLIENT_RELATION":
    default: {
      if (f.desabonne) return "DESABONNE";
      if (f.canal === "COURRIEL" && f.automatique && f.desabonneTexto) return "DESABONNE";
      if (f.prix) return "PRIX";
      return f.automatique && f.leadArchive ? "LEAD_ARCHIVE" : null;
    }
  }
}

// ── Normalisation des destinataires ─────────────────────────────────────────

/** 10 derniers chiffres d'un numéro, d'un chatGuid (« SMS;-;+1418… ») ou d'un numéro E.164 ; null si moins de 10. */
export function dixChiffres(numeroOuGuid: string | null | undefined): string | null {
  const brut = (numeroOuGuid ?? "").includes(";-;") ? (numeroOuGuid ?? "").split(";-;").pop() ?? "" : numeroOuGuid ?? "";
  const chiffres = brut.replace(/\D/g, "");
  return chiffres.length >= 10 ? chiffres.slice(-10) : null;
}

/** Adresses d'un champ « À » (« Nom <a@b.c>, d@e.f ») en minuscules. */
export function adressesDe(to: string | null | undefined): string[] {
  return [...new Set(((to ?? "").match(/[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/g) ?? []).map((a) => a.toLowerCase()))];
}

/** Destinataire masqué pour le journal (4 derniers chiffres ; 1re lettre de l'adresse). */
export function masquer(canal: CanalGarde, valeur: string): string {
  if (canal === "SMS") return `…${valeur.slice(-4)}`;
  const [u, d] = valeur.split("@");
  return d ? `${(u ?? "").slice(0, 1)}***@${d}` : "***";
}

// ── Mode (réglage de l'organisation, en cache 30 s) ─────────────────────────

const cacheMode = new Map<string, { mode: ModeGarde; t: number }>();

export function lireModeTexte(v: string | null | undefined, defaut: ModeGarde = MODE_GARDE_DEFAUT): ModeGarde {
  return v === "bloquant" || v === "observation" ? v : defaut;
}

export async function modeGarde(orgId?: string): Promise<ModeGarde> {
  const org = orgId ?? (await getOrgId());
  const c = cacheMode.get(org);
  if (c && Date.now() - c.t < 30_000) return c.mode;
  let mode: ModeGarde = modeParDefaut(org);
  try {
    mode = lireModeTexte(await reglagesDe(org).lire(CLE_MODE_GARDE), modeParDefaut(org));
  } catch (e) {
    journal.warn(`[garde-envoi] mode illisible, ${mode} par défaut`, e);
  }
  cacheMode.set(org, { mode, t: Date.now() });
  return mode;
}

/** Change le mode de l'organisation active (MCP `envoi.gardeMode`), sans rebuild ; effet immédiat dans ce processus. */
export async function ecrireModeGarde(mode: ModeGarde): Promise<ModeGarde> {
  const org = await getOrgId();
  await reglagesDe(org).ecrire(CLE_MODE_GARDE, mode);
  oublierModeGarde(org);
  journal.warn(`[garde-envoi] mode de l'organisation ${org} → ${mode}`);
  return mode;
}

/** Oublie le mode en cache (après un changement par le MCP). */
export function oublierModeGarde(orgId?: string): void {
  if (orgId) cacheMode.delete(orgId);
  else cacheMode.clear();
}

// ── Lecture des faits en base ───────────────────────────────────────────────

async function faitsEnBase(
  canal: CanalGarde,
  destinataire: string,
  texte: string,
  ctx: ContexteEnvoi,
  orgId: string,
): Promise<{ faits: FaitsEnvoi; valeurs: string[] }> {
  const db = prismaPourOrg(prisma, orgId);
  const automatique = ctx.automatique === true;
  const faits: FaitsEnvoi = {
    canal,
    categorie: ctx.categorie,
    gabarit: ctx.gabarit ?? null,
    automatique,
    desabonne: false,
    desabonneTexto: false,
    desabonnementRecent: false,
    prix: contientUnPrix(texte),
    leadArchive: false,
  };
  const lead = ctx.leadId
    ? await db.lead.findUnique({ where: { id: ctx.leadId }, select: { optOut: true, archivedAt: true } })
    : null;
  faits.leadArchive = !!lead?.archivedAt;

  if (canal === "SMS") {
    const n = dixChiffres(destinataire);
    const valeurs = n ? [n] : [];
    const ligne = n
      ? await db.desabonnementContact.findFirst({ where: { canal: "SMS", valeur: n, retireLe: null }, select: { createdAt: true } })
      : null;
    faits.desabonne = !!ligne || !!lead?.optOut;
    faits.desabonnementRecent = !!ligne && Date.now() - ligne.createdAt.getTime() < DELAI_ADIEU_MS;
    return { faits, valeurs };
  }

  const valeurs = adressesDe(destinataire);
  if (valeurs.length) {
    const egal = valeurs.map((a) => ({ email: { equals: a, mode: "insensitive" as const } }));
    const [ligne, client, partenaire, st] = await Promise.all([
      db.desabonnementContact.findFirst({ where: { canal: "COURRIEL", valeur: { in: valeurs }, retireLe: null }, select: { id: true } }),
      db.client.findFirst({ where: { emailOptOut: true, OR: egal }, select: { id: true } }),
      db.referrer.findFirst({ where: { emailOptOut: true, OR: egal }, select: { id: true } }),
      db.sousTraitant.findFirst({ where: { emailOptOut: true, OR: egal }, select: { id: true } }),
    ]);
    faits.desabonne = !!(ligne || client || partenaire || st);
  }
  // D-L1-a : STOP par texto → plus de prospection ni de relance AUTOMATIQUE par courriel (le transactionnel continue).
  if (ctx.categorie === "CLIENT_RELATION" && automatique) {
    faits.desabonneTexto =
      !!lead?.optOut ||
      (valeurs.length > 0 &&
        !!(await db.lead.findFirst({
          where: { optOut: true, contacts: { some: { OR: valeurs.map((a) => ({ email: { equals: a, mode: "insensitive" as const } })) } } },
          select: { id: true },
        })));
  }
  return { faits, valeurs };
}

/**
 * Raison pour laquelle CET envoi serait refusé (null = permis), sans tenir compte du mode. Lit la base.
 * `texte` = le texto, ou le texte analysé du courriel (lib/envoi/prix.ts#texteDuCourriel).
 */
export async function refusEnvoi(
  canal: CanalGarde,
  destinataire: string,
  texte: string,
  ctx: ContexteEnvoi,
  orgId?: string,
): Promise<RaisonRefus | null> {
  if (ctx.categorie === "INTERNE") return null;
  const { faits } = await faitsEnBase(canal, destinataire, texte, ctx, orgId ?? (await getOrgId()));
  return regleEnvoi(faits);
}

/**
 * Point d'appel de lib/sms.ts et lib/gmail.ts.
 *  - Mode observation (défaut) : journalise ce qui aurait été refusé et laisse passer. Ne lève JAMAIS rien : une
 *    erreur de lecture (organisation, mode, base indisponible) ou même du journal est avalée, l'envoi part.
 *  - Mode bloquant : lève EnvoiRefuse ; une erreur de lecture remonte (l'envoi est réessayé plus tard, jamais
 *    envoyé sans contrôle). Le mode lui-même illisible = défaut de l'organisation (modeParDefaut).
 */
export async function garderEnvoi(
  canal: CanalGarde,
  destinataire: string,
  texte: string,
  ctx: ContexteEnvoi,
  orgId?: string,
): Promise<void> {
  let mode: ModeGarde = modeParDefaut(orgId);
  try {
    if (ctx.categorie === "INTERNE") return;
    const org = orgId ?? (await getOrgId());
    mode = await modeGarde(org);
    const { faits, valeurs } = await faitsEnBase(canal, destinataire, texte, ctx, org);
    const raison = regleEnvoi(faits);
    if (!raison) return;
    const qui = valeurs.map((v) => masquer(canal, v)).join(", ") || "?";
    const detail = `${canal} ${ctx.categorie}${ctx.automatique ? " auto" : ""}${ctx.source ? ` (${ctx.source})` : ""}${ctx.leadId ? ` lead ${ctx.leadId}` : ""} → ${qui}`;
    if (mode === "bloquant") {
      journal.warn(`[garde-envoi] REFUSÉ (${raison}) ${detail}`);
      throw new EnvoiRefuse(raison, canal);
    }
    journal.warn(`[garde-envoi] aurait refusé (${raison}) ${detail} — ${messageRefus(raison, canal)}`);
  } catch (e) {
    if (mode === "bloquant") throw e;
    try {
      journal.warn(`[garde-envoi] contrôle impossible (${canal}, observation : envoi laissé passer)`, e);
    } catch {
      /* même le journal en panne ne doit pas empêcher l'envoi en observation */
    }
  }
}
