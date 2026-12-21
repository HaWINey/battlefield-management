/**
 * Exécution d'une entrée du catalogue du pont (plan 18).
 * Appelée par serveur.ts (dans avecActeurMcp + avecOrganisation) et par l'approbation (session réelle de l'admin).
 */
import { isRedirectError, getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isNotFoundError } from "next/dist/client/components/not-found";
import { journal } from "@/lib/journal";
import { CATEGORIES_SENSIBLES, MARQUE_HEURE_QUEBEC, schemaPublic, type ActionMcp } from "./types";
import type { CleFonction } from "@/lib/acces/fonctions";

/** Une action réservée à l'opératrice n'existe pas pour les autres entreprises. */
export async function visiblePour(a: ActionMcp, orgId?: string): Promise<boolean> {
  if (!a.operateurSeulement) return true;
  const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
  const org = orgId ?? (await (await import("@/lib/organisation/contexte")).getOrgId());
  return org === ORG_OPERATEUR_ID;
}

/** Actions visibles pour l'entreprise (celle du contexte si orgId absent). */
export async function catalogue(orgId?: string): Promise<ActionMcp[]> {
  const tout = (await import("./catalogue")).CATALOGUE;
  const out: ActionMcp[] = [];
  for (const a of tout) if (await visiblePour(a, orgId)) out.push(a);
  return out;
}

export async function trouverAction(nom: string, orgId?: string): Promise<ActionMcp | undefined> {
  const a = (await import("./catalogue")).CATALOGUE_PAR_NOM.get(nom);
  return a && (await visiblePour(a, orgId)) ? a : undefined;
}

export const estSensible = (a: Pick<ActionMcp, "categorie" | "approbation">): boolean =>
  a.approbation === true || CATEGORIES_SENSIBLES.has(a.categorie);

/** Page de l'interface de chaque module du catalogue (sa fonction du forfait s'applique aussi au pont). */
export const PAGE_DU_MODULE: Record<string, string> = {
  leads: "/leads",
  // « Ma journée » (/dashboard) : lit et agit sur les leads et leurs avis → même fonction que les leads (CRM de base).
  tableau_bord: "/leads",
  // Cloche des notifications : dans tout le CRM → fonction de base (comme le tableau de bord).
  notifications: "/leads",
  // Recherche globale ⌘K (L3-06) : dans tout le CRM → fonction de base.
  recherche: "/leads",
  conversations: "/conversations",
  agenda: "/agenda",
  taches: "/taches",
  clients: "/clients",
  projets: "/projets",
  gantt: "/projets",
  demarrage_projet: "/projets",
  sous_traitants: "/sous-traitants",
  pointage: "/pointage",
  equipe: "/equipe",
  devis: "/devis",
  contrat: "/devis",
  estimateur: "/estimations",
  fiches: "/fiches",
  configurateur: "/configurateurs",
  comptabilite: "/comptabilite",
  campagnes: "/campagnes",
  infolettre: "/marketing-analyse/infolettre",
  referencement: "/referencement",
  fournisseurs: "/fournisseurs",
  marketing: "/marketing",
  documents: "/documents",
  scanner: "/scanner",
  entreprise: "/admin/entreprise",
  pap: "/porte-a-porte",
  client_projet: "/projets",
  rendus: "/clients",
  service: "/service",
  // L7-02 : page Rendement (fonction « site_web », comme /marketing-analyse) ; onglet Semaine = même page.
  rendement: "/rendement",
  rendement_semaine: "/rendement?onglet=semaine",
};

function pageDe(a: Pick<ActionMcp, "module" | "nom">): string | undefined {
  if (a.module === "prospection") return a.nom.startsWith("ventes.") ? "/ventes" : /permis/i.test(a.nom) ? "/admin/permis" : "/admin/leads";
  if (a.nom.startsWith("marque.")) return "/parametres/marque";
  return PAGE_DU_MODULE[a.module];
}

/**
 * Fonctions du forfait exigées par une entrée : celle de son nom d'action, celle de la page de son module, et celles
 * de la table du connecteur (module du pont + nom, lib/acces/fonctions.ts : FONCTION_DU_MODULE_MCP,
 * FONCTIONS_PAR_NOM_MCP). Lue par tools/list, actions_crm, l'appel direct ET avant toute demande d'approbation.
 */
export async function fonctionsDeLAction(a: Pick<ActionMcp, "module" | "nom">): Promise<CleFonction[]> {
  // Mémorisé : la table est statique, et tools/list / actions_crm la lisent pour tout le catalogue.
  const k = `${a.module}|${a.nom}`;
  const connu = FONCTIONS_MEMO.get(k);
  if (connu) return connu;
  const { fonctionDeAction, fonctionDePage, fonctionsDuPont } = await import("@/lib/acces/fonctions");
  const page = pageDe(a);
  const r = [...new Set([fonctionDeAction(a.nom), page ? fonctionDePage(page) : null, ...fonctionsDuPont(a)].filter((c): c is NonNullable<typeof c> => !!c))];
  FONCTIONS_MEMO.set(k, r);
  return r;
}
const FONCTIONS_MEMO = new Map<string, CleFonction[]>();

/**
 * Refus du forfait pour une action (null = permise) : une fonction exigée qui n'est pas INCLUSE (« permis »).
 * Décision du propriétaire (audit 2e organisation, ISO-MCP-HORSPLAN) : au connecteur, toute action d'une fonction hors
 * forfait est refusée, LECTURE COMPRISE — la règle R7 « lecture seule si la fonction est désactivée » ne vaut que pour
 * les PAGES de l'application (lib/acces/garde.ts), pas pour le MCP. Organisation du contexte (celle du jeton).
 */
export async function refusDuForfait(a: Pick<ActionMcp, "module" | "nom" | "categorie">): Promise<string | null> {
  const { etatFonction } = await import("@/lib/acces/garde");
  const { MESSAGE_FONCTION_NON_INCLUSE } = await import("@/lib/acces/fonctions");
  for (const cle of await fonctionsDeLAction(a)) {
    if ((await etatFonction(cle)) !== "permis") return MESSAGE_FONCTION_NON_INCLUSE;
  }
  return null;
}

/**
 * Actions MONTRÉES à l'entreprise (tools/list, actions_crm, actions proches) : celles dont toutes les fonctions sont
 * incluses dans son forfait (« mcp » compris ; une fonction en lecture seule n'est pas « incluse »). L'opératrice voit
 * tout le catalogue, comme avant (chaque appel reste vérifié par executerAction).
 */
export async function catalogueListe(orgId?: string): Promise<ActionMcp[]> {
  const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
  // Organisation inconnue (hors contexte) : comportement d'avant, le catalogue visible.
  const org = orgId ?? (await (await import("@/lib/organisation/contexte")).organisationConnue());
  if (!org || org === ORG_OPERATEUR_ID) return catalogue(orgId);
  const tout = await catalogue(org);
  const { etatFonction } = await import("@/lib/acces/garde");
  const etats = new Map<string, boolean>();
  const incluse = async (cle: string): Promise<boolean> => {
    if (!etats.has(cle)) etats.set(cle, (await etatFonction(cle as CleFonction, org)) === "permis");
    return etats.get(cle)!;
  };
  if (!(await incluse("mcp"))) return [];
  const out: ActionMcp[] = [];
  for (const a of tout) {
    let ok = true;
    for (const cle of await fonctionsDeLAction(a)) if (!(await incluse(cle))) { ok = false; break; }
    if (ok) out.push(a);
  }
  return out;
}

/** Arguments requis manquants (contrôle léger : l'action valide le reste elle-même). */
export function manquants(a: ActionMcp, args: Record<string, unknown>): string[] {
  return (a.schema.required ?? []).filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
}

/**
 * L1-08 : chaque argument dont le schéma porte la marque S.dateHeure est lu en heure de Québec (le conteneur est en
 * UTC : « 14:00 » devenait 9 h ou 10 h). lireDateHeureQuebec est idempotente : une valeur avec Z / ±hh:mm ou une date
 * seule passe telle quelle. Renvoie une copie (les arguments d'origine, gardés par l'approbation, ne changent pas).
 */
export async function lireHeuresQuebec(a: Pick<ActionMcp, "schema">, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const cles = Object.entries(a.schema.properties ?? {})
    .filter(([k, p]) => !!p && typeof p === "object" && (p as Record<string, unknown>)[MARQUE_HEURE_QUEBEC] === true && typeof args[k] === "string")
    .map(([k]) => k);
  if (!cles.length) return args;
  const { lireDateHeureQuebec } = await import("@/lib/leads/rdv-requis");
  const out = { ...args };
  for (const k of cles) if ((out[k] as string).trim()) out[k] = lireDateHeureQuebec(out[k] as string);
  return out;
}

/** Exécute l'action ; jamais d'exception vers le modèle : { ok:false, error } à la place. */
export async function executerAction(a: ActionMcp, argsBruts: Record<string, unknown>): Promise<unknown> {
  const args = await lireHeuresQuebec(a, argsBruts ?? {});
  const manque = manquants(a, args);
  // Le schéma est joint : l'appelant corrige sans repasser par actions_crm.
  if (manque.length) return { ok: false, error: `Arguments obligatoires manquants : ${manque.join(", ")}.`, description: a.description, arguments_attendus: schemaPublic(a.schema) };
  if (!(await visiblePour(a))) return { ok: false, error: `Action inconnue : ${a.nom}.` };
  // Module 13 R6 : la fonction du module doit être incluse dans l'accès de l'entreprise — par le nom de l'action ET par
  // la page du module (certaines fonctions du CRM ne sont gardées que par leur page, que le pont ne traverse pas).
  // Au connecteur, pas de lecture seule (R7) : une fonction hors forfait refuse aussi les lectures.
  const refus = await refusDuForfait(a);
  if (refus) return { ok: false, error: refus };
  try {
    const r = await a.appeler(args ?? {});
    return r === undefined ? { ok: true } : r;
  } catch (e) {
    if (isRedirectError(e)) {
      const url = getURLFromRedirectError(e) ?? "";
      // requireRole/requireUser redirigent vers /login ou /dashboard quand l'accès est refusé.
      if (/^\/(login|dashboard|portail)(\?|$)/.test(url) || url.startsWith("/api/session/fin")) {
        return { ok: false, error: "Accès refusé : ton rôle ne permet pas cette action." };
      }
      return { ok: true, redirection: url };
    }
    if (isNotFoundError(e)) return { ok: false, error: "Élément introuvable." };
    const code = (e as { code?: string } | null)?.code;
    if (code === "FONCTION_NON_INCLUSE" || code === "QUOTA_DEPASSE" || code === "ESPACE_PLEIN") return { ok: false, error: (e as Error).message };
    journal.error(`[mcp-pont] ${a.nom} en échec`, e);
    return { ok: false, error: `Erreur : ${((e as Error)?.message ?? "inattendue").slice(0, 300)}` };
  }
}
