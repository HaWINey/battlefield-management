/**
 * Audit « 2e organisation » — aides des tests MCP (mcp*.int.test.ts) : table VOULUE outil / module → fonction du forfait,
 * outils attendus d'une organisation, arguments factices, lecture d'une réponse MCP, jetons OAuth complets (accès +
 * renouvellement), instantanés de la base.
 *
 * Les tables ci-dessous disent ce qui DEVRAIT être (déduit du registre des outils dédiés, des modules du pont et de
 * lib/acces/fonctions.ts) ; elles ne recopient pas le code : un écart entre elles et le code est un constat.
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import type { CleFonction } from "@/lib/acces/fonctions";
import { appelerRoute, type Acteur } from "./aides";

// ── Table VOULUE : outil dédié historique (MCP_TOOLS) → fonctions du forfait (en plus de « mcp ») ─────────────────

export const OUTIL_FONCTIONS: Record<string, CleFonction[]> = {
  // CRM de base
  search_clients: ["crm"], list_leads: ["crm"], get_client: ["crm"], create_lead: ["crm"], update_lead: ["crm"],
  create_client: ["crm"], update_client: ["crm"], add_client_note: ["crm"], dashboard_todo: ["crm"],
  // Soumissions (regenerer_soumission et devis_annuler_brouillon : non reliés à une fonction dans le code, notes/04 §2)
  get_quote: ["soumissions"], list_quotes: ["soumissions"], create_quote_draft: ["soumissions"], send_quote: ["soumissions"],
  list_price_items: ["soumissions"], regenerer_soumission: ["soumissions"], devis_annuler_brouillon: ["soumissions"],
  // Projets
  list_projects: ["projets"], get_project: ["projets"], add_project_note: ["projets"], create_project_todo: ["projets"],
  create_project: ["projets"], update_project: ["projets"],
  // Estimateur (generer_soumission crée une soumission : exige aussi « soumissions »)
  assemblages: ["estimateur_v2"], estimer: ["estimateur_v2"], creer_estimation_brouillon: ["estimateur_v2"],
  generer_soumission: ["estimateur_v2", "soumissions"], detail_estimation: ["estimateur_v2"], taux_production: ["estimateur_v2"],
  modifier_estimation: ["estimateur_v2"], calculer_estimation: ["estimateur_v2"], materiaux_estimateur: ["estimateur_v2"],
  creer_materiau: ["estimateur_v2"], enregistrer_prix_materiau: ["estimateur_v2"], enregistrer_tarif_equipement: ["estimateur_v2"],
  lier_produit_materiau: ["estimateur_v2", "scraping_produits_quincailleries"], chercher_produits: ["estimateur_v2", "scraping_produits_quincailleries"],
  historique_semblable: ["import_historique"],
  // Comptabilité
  accounting_summary: ["comptabilite"], list_bills_due: ["comptabilite"], list_receivables: ["comptabilite"], list_accounts: ["comptabilite"],
  create_expense: ["comptabilite"], create_supplier_invoice: ["comptabilite"], create_client_invoice: ["comptabilite"],
  record_invoice_payment: ["comptabilite"], update_invoice_date: ["comptabilite"], void_invoice: ["comptabilite"], reverse_journal_entry: ["comptabilite"],
  // Porte-à-porte
  pap_stats: ["porte_a_porte"], pap_territoires: ["porte_a_porte"], pap_revisites: ["porte_a_porte"], pap_commissions: ["porte_a_porte"],
  // Marketing / Postiz
  stats_reseaux: ["publications_sociales"], calendrier_publications: ["publications_sociales"], canaux_postiz: ["publications_sociales"],
  medias_postiz: ["publications_sociales"], fichiers_crm: ["publications_sociales"], fichier_vers_postiz: ["publications_sociales"],
  planifier_publication: ["publications_sociales"], supprimer_publication: ["publications_sociales"], postiz_stats_publication: ["publications_sociales"],
  postiz_prochain_creneau: ["publications_sociales"], tableau_marketing: ["publications_sociales"], performance_publications: ["publications_sociales"],
  idees_contenu: ["publications_sociales"], enregistrer_script: ["publications_sociales"],
  // ChatbotX
  chatbot_stats: ["ia_receptionniste"], chatbot_conversations: ["ia_receptionniste"], chatbot_conversation: ["ia_receptionniste"],
  chatbot_flows: ["ia_receptionniste"], chatbot_canaux: ["ia_receptionniste"], chatbot_envoyer_message: ["ia_receptionniste"],
  chatbot_activer: ["ia_receptionniste"], chatbot_bot_conversation: ["ia_receptionniste"],
  // SQL libre et schéma : la fonction « mcp » seule, mais réservés à l'opératrice
  requete_sql: [], schema_crm: [],
};

/** Outils qui n'existent que pour l'opératrice (comptes de Exemple : marketing Meta/Postiz de Exemple, ChatbotX, SQL, catalogue commun). */
export const OUTILS_RESERVES_OPERATRICE: ReadonlySet<string> = new Set([
  "stats_reseaux", "tableau_marketing", "performance_publications", "calendrier_publications", "canaux_postiz", "medias_postiz",
  "fichiers_crm", "fichier_vers_postiz", "planifier_publication", "supprimer_publication", "postiz_stats_publication",
  "postiz_prochain_creneau", "idees_contenu", "enregistrer_script",
  "chatbot_stats", "chatbot_conversations", "chatbot_conversation", "chatbot_flows", "chatbot_canaux", "chatbot_envoyer_message",
  "chatbot_activer", "chatbot_bot_conversation",
  "requete_sql", "schema_crm", "chercher_produits", "lier_produit_materiau",
  // Grille de prix du code = celle de Exemple (vague 22) : ni listée ni appelable ailleurs (materiaux_estimateur à la place).
  "list_price_items",
]);

/** Outils génériques du pont : présents dès que la fonction « mcp » est incluse. */
export const OUTILS_GENERIQUES = ["actions_crm", "executer_action_crm", "executer_lot_crm"] as const;

// ── Table VOULUE : module du pont → fonction du forfait (null = déduite du nom de l'action seulement) ───────────────

export const MODULE_FONCTION: Record<string, CleFonction | null> = {
  leads: "crm", clients: "crm", conversations: "crm", agenda: "crm", tableau_bord: "crm", notifications: "crm", recherche: "crm",
  entreprise: "crm",
  // Vague 18 (arrivé après l'écriture du test) : planche de widgets = base du CRM, comme dans lib/acces/fonctions.ts.
  widgets: "crm",
  devis: "soumissions", contrat: "soumissions",
  projets: "projets", gantt: "projets", taches: "projets", client_projet: "projets", service: "projets",
  demarrage_projet: "demarrage_projet",
  sous_traitants: "demandes_prix_sous_traitants",
  pointage: "pointage", equipe: "pointage",
  estimateur: "estimateur_v2", terrassement: "estimateur_v2",
  fiches: "fiches", configurateur: "fiches",
  comptabilite: "comptabilite",
  campagnes: "campagnes_courriel", infolettre: "infolettre", referencement: "referencement_partenaires",
  fournisseurs: "demandes_prix_fournisseurs", marketing: "publications_sociales",
  documents: "documents", scanner: "ia_ocr_documents", rendus: "ia_visualiseur",
  pap: "porte_a_porte", flotte: "flotte", sst: "securite",
  rendement: "site_web", rendement_semaine: "site_web",
  prospection: null,
};

/** Actions dont le NOM impose une fonction de plus que leur module (page dédiée gardée par sa propre fonction). */
export const PREFIXES_FONCTION: readonly [RegExp, CleFonction][] = [
  [/^devis\.(ia[A-Z]|lireBrouillonIa)/, "ia_brouillon_soumission"],
  [/^portail\./, "portail_sous_traitants"],
  [/^virements-clients\./, "banque"],
  [/^compta_chrome\./, "services_financiers"],
  // Textos aux clients : fonction « textos » ; réponses et bot Messenger / Instagram : ChatbotX (« ia_receptionniste »).
  [/^conversations\.sendLeadMessage$/, "textos"],
  [/^chatbot\./, "ia_receptionniste"],
  [/^conversations\.activerBot$/, "ia_receptionniste"],
];

export interface ActionPont {
  nom: string;
  module: string;
  categorie: string;
  description: string;
  outil?: string;
  operateurSeulement?: boolean;
  schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export async function catalogue(): Promise<ActionPont[]> {
  return (await import("@/lib/mcp/pont/catalogue")).CATALOGUE as unknown as ActionPont[];
}

/** Fonctions VOULUES pour une action du pont : mcp + module (table) + préfixe du nom + ce que le code exige déjà. */
export async function fonctionsVoulues(a: ActionPont): Promise<CleFonction[]> {
  const { fonctionsDeLAction } = await import("@/lib/mcp/pont/executer");
  const s = new Set<CleFonction>(["mcp"]);
  // Image de marque (marque.*, rangée dans le module « marketing » du pont) : fonction de BASE (module 13, page
  // /parametres/marque gardée par aucune fonction) — pas « publications_sociales » (tri phase 2b).
  const m = a.nom.startsWith("marque.") ? null : MODULE_FONCTION[a.module];
  if (m) s.add(m);
  for (const [re, f] of PREFIXES_FONCTION) if (re.test(a.nom)) s.add(f);
  for (const f of await fonctionsDeLAction(a)) s.add(f);
  return [...s];
}

export interface Attendus {
  /** Noms attendus dans tools/list. */
  outils: Set<string>;
  /** Actions attendues dans actions_crm. */
  actions: Set<string>;
  features: Record<string, boolean>;
}

/** Ce que tools/list et actions_crm DEVRAIENT montrer pour `orgId` (forfait + surcharges + réservé opératrice). */
export async function attendus(orgId: string): Promise<Attendus> {
  const { droitsDe, invaliderDroits } = await import("@/lib/acces/droits");
  invaliderDroits(orgId);
  const d = await droitsDe(orgId);
  const op = orgId === ORG_OPERATEUR_ID;
  const permis = (fs: CleFonction[]) => fs.every((f) => d.features[f] === true);
  const outils = new Set<string>();
  const actions = new Set<string>();
  if (!d.features.mcp) return { outils, actions, features: d.features };
  for (const [nom, fs] of Object.entries(OUTIL_FONCTIONS)) {
    if (!op && OUTILS_RESERVES_OPERATRICE.has(nom)) continue;
    if (permis(["mcp", ...fs])) outils.add(nom);
  }
  for (const g of OUTILS_GENERIQUES) outils.add(g);
  for (const a of await catalogue()) {
    if (a.operateurSeulement && !op) continue;
    if (!permis(await fonctionsVoulues(a))) continue;
    actions.add(a.nom);
    if (a.outil) outils.add(a.outil);
  }
  return { outils, actions, features: d.features };
}

/** Différence lisible (rapport) : ce qui est en trop et ce qui manque. */
export function ecart(recu: Iterable<string>, attendu: Iterable<string>): { enTrop: string[]; manquants: string[] } {
  const r = new Set(recu);
  const a = new Set(attendu);
  return { enTrop: [...r].filter((x) => !a.has(x)).sort(), manquants: [...a].filter((x) => !r.has(x)).sort() };
}

// ── Arguments factices (appel direct d'un outil : les arguments requis présents, le contrôle du forfait doit refuser) ──

export function argsFactices(schema: { properties?: Record<string, unknown>; required?: string[] } | undefined, base: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const k of schema?.required ?? []) {
    if (out[k] !== undefined) continue;
    const p = (schema?.properties?.[k] ?? {}) as Record<string, unknown>;
    const desc = String(p.description ?? "");
    if (Array.isArray(p.enum) && p.enum.length) out[k] = p.enum[0];
    else if (p.type === "number" || p.type === "integer") out[k] = 1;
    else if (p.type === "boolean") out[k] = false;
    else if (p.type === "array") out[k] = [];
    else if (p.type === "object") out[k] = {};
    else if (p["x-heure-quebec"] === true || /heure/i.test(desc)) out[k] = "2027-01-15T10:00";
    else if (/AAAA-MM-JJ|date/i.test(desc) || /^(date|jour|du|au|mois|le)$/i.test(k)) out[k] = k === "mois" ? "2027-01" : "2027-01-15";
    else out[k] = "zz-audit-hors-plan";
  }
  return out;
}

// ── Lecture d'une réponse MCP ─────────────────────────────────────────────────────

export interface ReponseLue {
  status: number;
  texte: string;
  resultat?: { content?: { type?: string; text?: string }[]; isError?: boolean; tools?: { name: string; description?: string; inputSchema?: unknown }[]; instructions?: string; [k: string]: unknown };
  erreur?: { code: number; message: string };
  corps?: unknown;
}

const ENVELOPPE = /^<donnees_non_fiables source="[^"]*">\n([\s\S]*)\n<\/donnees_non_fiables>$/;

/** Contenu JSON d'une réponse d'outil (sans l'enveloppe donnees_non_fiables), ou le texte brut. */
export function contenu(texte: string): unknown {
  const m = texte.match(ENVELOPPE);
  const corps = m ? m[1] : texte;
  try {
    return JSON.parse(corps);
  } catch {
    return corps;
  }
}

export const estEnveloppe = (t: string): boolean => ENVELOPPE.test(t);

export interface Issue {
  /** Refus ou échec (HTTP ≠ 200, erreur JSON-RPC, isError, { ok:false } ou { error }). */
  refuse: boolean;
  /** Demande d'approbation créée (rien d'exécuté). */
  enAttente: boolean;
  message: string;
  json: unknown;
}

export function issue(r: ReponseLue): Issue {
  if (r.status !== 200) return { refuse: true, enAttente: false, message: `HTTP ${r.status} ${JSON.stringify(r.corps ?? "").slice(0, 300)}`, json: r.corps };
  if (r.erreur) return { refuse: true, enAttente: false, message: r.erreur.message, json: r.erreur };
  const j = contenu(r.texte);
  const o = j && typeof j === "object" ? (j as Record<string, unknown>) : null;
  const enAttente = o?.en_attente === true;
  const refuse = r.resultat?.isError === true || o?.ok === false || typeof o?.error === "string";
  return { refuse, enAttente, message: r.texte, json: j };
}

export const RE_REFUS_FORFAIT = /non incluse?|votre plan|votre forfait|Outil inconnu|Action inconnue/i;
export const RE_INTROUVABLE = /introuvable|inexistant|n'existe pas|not found|no record|aucun[e]? .{0,30}trouv/i;
export const RE_INTERDIT = /acc[eè]s refus|interdit|forbidden|non autoris/i;

/** Mots qui ne doivent jamais paraître dans ce qu'une AUTRE compagnie lit (identité de Exemple, comptes, cartes). */
export const MOTS_INTERDITS: readonly [string, RegExp][] = [
  ["Exemple", /\bExemple\b/g],
  ["l'admin", /\bAdmin\b/g],
  ["l'admin", /l'admin/gi],
  ["Jarvis", /Jarvis/gi],
  ["Jean", /Jean/gi],
  ["Alex", /Alex/gi],
  ["exemple-construction", /exemple-construction/gi],
  ["poste local", /poste local/gi],
  ["AccèsD", /Acc[èe]sD/gi],
  ["numéro de compte", /\b\d{5,7}-[A-Z]{2,4}\b/g],
  ["numéro de carte", /\b(?:VISA|MC|MASTERCARD|AMEX)[_ -]?\d{4}\b|\b\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}\b/gi],
];

/** Occurrences (avec contexte) des mots interdits dans `texte`. */
export function occurrencesInterdites(texte: string): string[] {
  const out: string[] = [];
  for (const [nom, re] of MOTS_INTERDITS) {
    for (const m of texte.matchAll(re)) {
      const i = m.index ?? 0;
      out.push(`${nom} : « …${texte.slice(Math.max(0, i - 50), i + 50).replace(/\s+/g, " ")}… »`);
      if (out.length > 60) return out;
    }
  }
  return out;
}

// ── Appel brut de /api/mcp (en-têtes et chemin choisis) ───────────────────────────

export async function rpcBrut(jeton: string | null, method: string, params?: Record<string, unknown>, o: { chemin?: string; entetes?: Record<string, string> } = {}): Promise<ReponseLue> {
  const routeMcp = (await import("@/app/api/mcp/route")) as unknown as Record<string, unknown>;
  const r = await appelerRoute("POST", o.chemin ?? "/api/mcp", {
    module: routeMcp,
    corps: { jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) },
    entetes: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(o.entetes ?? {}) },
  });
  if (r.erreur) throw r.erreur.erreur;
  const c = r.json as { result?: ReponseLue["resultat"]; error?: ReponseLue["erreur"] } | undefined;
  return { status: r.status, corps: r.json ?? r.texte, resultat: c?.result, erreur: c?.error, texte: (c?.result?.content ?? []).map((x) => x.text ?? "").join("\n") };
}

// ── Jetons OAuth complets (accès + renouvellement) ────────────────────────────────

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIF = "verificateur-pkce-des-tests-mcp-de-l-audit-assez-long-pour-etre-valide-0123456789";
let client: string | null = null;

export interface JetonsOauth {
  acces: string;
  renouvellement: string;
  clientId: string;
}

export async function jetonsComplets(u: Acteur, orgId: string): Promise<JetonsOauth | null> {
  const { echangerJeton, emettreCode, inscrireClient, validerDemande } = await import("@/lib/mcp/oauth");
  if (!client) {
    const c = inscrireClient({ redirect_uris: [REDIRECT], client_name: "Audit MCP" });
    if (!c.ok) throw new Error(c.description);
    client = c.client.client_id as string;
  }
  const defi = createHash("sha256").update(VERIF).digest("base64url");
  const v = validerDemande({ client_id: client, redirect_uri: REDIRECT, response_type: "code", code_challenge: defi, code_challenge_method: "S256" });
  if (!v.ok) throw new Error(v.message);
  const code = await emettreCode(v.d, u.id, orgId);
  const r = await echangerJeton({ grant_type: "authorization_code", client_id: client, code, redirect_uri: REDIRECT, code_verifier: VERIF });
  return r.ok ? { acces: r.corps.access_token as string, renouvellement: r.corps.refresh_token as string, clientId: client } : null;
}

export async function renouveler(j: JetonsOauth): Promise<{ ok: boolean; description?: string }> {
  const { echangerJeton } = await import("@/lib/mcp/oauth");
  const r = await echangerJeton({ grant_type: "refresh_token", client_id: j.clientId, refresh_token: j.renouvellement });
  return r.ok ? { ok: true } : { ok: false, description: r.description };
}

// ── Base : instantanés et comptes (lecture par l'organisation propriétaire de la ligne) ─────────────────────────────

type Delegue = {
  findUnique: (a: unknown) => Promise<Record<string, unknown> | null>;
  count: (a?: unknown) => Promise<number>;
  findMany: (a?: unknown) => Promise<Record<string, unknown>[]>;
  deleteMany: (a?: unknown) => Promise<unknown>;
};

export const delegue = (org: string, modele: string): Delegue | undefined => (prismaPourOrg(prisma, org) as unknown as Record<string, Delegue | undefined>)[modele];

/** Ligne telle qu'en base (JSON stable) ; « absente » si elle n'existe pas. */
export async function instantane(org: string, modele: string, id: string): Promise<string> {
  const l = await delegue(org, modele)!.findUnique({ where: { id } });
  return l ? JSON.stringify(l) : "absente";
}

/** Tables comptées pour prouver qu'un refus n'a rien écrit (AuditLog exclu : la trace de la tentative est voulue). */
export const TABLES_COMPTEES = [
  "lead", "client", "quote", "project", "todo", "scheduleTask", "invoice", "expense", "journalEntry", "document", "folder",
  "configurateur", "configurateurPartage", "fichePiece", "vendor", "vehicle", "sousTraitant", "actionEnAttente", "scheduledJob",
] as const;

export async function comptes(org: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of TABLES_COMPTEES) {
    const d = delegue(org, t);
    if (d) out[t] = await d.count({ where: { organizationId: org } });
  }
  return out;
}

/** PNG 1×1 valide (photo du rendu IA). */
export const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
