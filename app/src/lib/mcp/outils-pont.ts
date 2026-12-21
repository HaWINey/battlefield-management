/**
 * Outils MCP du pont générique (plan 18) : `actions_crm` (découverte) + `executer_action_crm` (exécution) + outils
 * dédiés déclarés par le catalogue (`outil`). Séparés de MCP_TOOLS : ils n'ont pas de handler autonome, serveur.ts
 * les exécute dans le contexte de l'acteur MCP et décide de l'approbation par la catégorie de l'action.
 */
import { catalogue, catalogueListe, estSensible, trouverAction } from "@/lib/mcp/pont/executer";
import { schemaPublic, type ActionMcp } from "@/lib/mcp/pont/types";
import { ENVOIS_DIRECTS_ADMIN, NOTE_ENVOI_DIRECT, NOTE_ENVOI_DIRECT_ENTREPRISE } from "@/lib/mcp/pont/envois-directs";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

export const OUTIL_DECOUVERTE = "actions_crm";
export const OUTIL_EXECUTION = "executer_action_crm";
export const OUTIL_LOT = "executer_lot_crm";
/** Nombre maximal d'appels dans un lot. */
export const MAX_LOT = 30;

export interface OutilPont {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

const NOTE_SENSIBLE = " ⚠ APPROBATION REQUISE (envoi, argent ou suppression) : l'appel crée une demande que l'admin approuve dans le CRM.";

export function outilsGeneriques(): OutilPont[] {
  return [
    {
      name: OUTIL_DECOUVERTE,
      description:
        "Liste les actions du CRM pilotables par executer_action_crm (toutes les fonctions du CRM : leads, clients, conversations, agenda, tâches, projets, Gantt, sous-traitants, devis, estimateur, fiches, comptabilité, pointage, documents, campagnes, infolettre, partenaires, prospection, fournisseurs…). Sans argument : les modules et leurs actions. Avec module ou recherche : le détail (description, catégorie, schéma des arguments). Si le nom de l'action est déjà connu, l'exécuter directement : un argument manquant renvoie le schéma.",
      inputSchema: {
        type: "object",
        properties: {
          module: { type: "string", description: "Module (ex. leads, agenda, projets, comptabilite)" },
          recherche: { type: "string", description: "Mots à chercher dans le nom ou la description" },
        },
      },
    },
    {
      name: OUTIL_EXECUTION,
      description:
        "Exécute une action du CRM (nom donné par actions_crm) avec ses arguments. L'action est celle de l'interface du CRM (mêmes contrôles de rôle, mêmes effets : suivis, journal, notifications). Les actions de catégorie sortant / argent / suppression N'EXÉCUTENT RIEN : elles créent une demande que l'admin approuve dans le CRM ; ne pas rappeler.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", description: "Nom de l'action, ex. leads.deplacer" },
          arguments: { type: "object", description: "Arguments selon le schéma de l'action (voir actions_crm)" },
        },
        required: ["action"],
      },
    },
    {
      name: OUTIL_LOT,
      description:
        `PLUSIEURS appels en UN seul (jusqu'à ${MAX_LOT}), exécutés dans l'ordre : à utiliser dès qu'il y a plus d'un changement ou plus d'une lecture à faire (ex. modifier 12 articles d'une liste d'achat, créer 8 tâches, déplacer plusieurs barres du Gantt, lire un projet + son plan + son Gantt). Chaque appel = { outil, arguments } où \`outil\` est le nom d'un outil (ex. tache_creer, gantt_deplacer_tache, get_quote) ou d'une action du CRM (ex. schedule.updateTask, demarrage-projet.achatModifier). Mêmes règles qu'un appel seul : envoi / argent / suppression = demande d'approbation, rien n'est exécuté. Renvoie le résultat de chaque appel, dans l'ordre. \`arreterSurErreur\` (défaut vrai) arrête au premier échec.`,
      inputSchema: {
        type: "object",
        properties: {
          appels: {
            type: "array",
            description: "Appels à faire, dans l'ordre",
            items: { type: "object", properties: { outil: { type: "string", description: "Nom de l'outil ou de l'action (module.verbe)" }, arguments: { type: "object" } }, required: ["outil"] },
          },
          arreterSurErreur: { type: "boolean", description: "Arrêter au premier échec (défaut vrai)" },
        },
        required: ["appels"],
      },
    },
  ];
}

/** `operatrice` : notes de l'opératrice (envois directs de l'admin) ; sinon celles d'une entreprise (réglage par compagnie). */
export function outilDedie(a: ActionMcp, operatrice = true): OutilPont {
  const note = ENVOIS_DIRECTS_ADMIN.has(a.nom) ? (operatrice ? NOTE_ENVOI_DIRECT : NOTE_ENVOI_DIRECT_ENTREPRISE) : estSensible(a) ? NOTE_SENSIBLE : "";
  return { name: a.outil!, description: `${a.description}${note}`, inputSchema: schemaPublic(a.schema), ...(a.ui ? { _meta: { ui: a.ui } } : {}) };
}

/** Outils dédiés MONTRÉS à l'entreprise : ceux des actions de son forfait (catalogueListe ; l'opératrice : tous). */
export async function outilsDedies(orgId?: string): Promise<OutilPont[]> {
  const op = (orgId ?? ORG_OPERATEUR_ID) === ORG_OPERATEUR_ID;
  return (await catalogueListe(orgId)).filter((a) => a.outil).map((a) => outilDedie(a, op));
}

/** Action visée par un appel d'outil du pont (générique ou dédié), ou null si l'outil n'est pas du pont. */
export async function actionDeLAppel(nom: string, args: Record<string, unknown>, orgId?: string): Promise<{ action: ActionMcp | undefined; arguments: Record<string, unknown> } | null> {
  if (nom === OUTIL_EXECUTION) {
    const a = await trouverAction(typeof args.action === "string" ? args.action.trim() : "", orgId);
    const brut = args.arguments;
    const parsed = typeof brut === "string" ? safeJson(brut) : brut;
    return { action: a, arguments: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {} };
  }
  const dedie = (await catalogue(orgId)).find((a) => a.outil === nom);
  return dedie ? { action: dedie, arguments: args } : null;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** Noms d'actions proches d'un nom inconnu (même module, ou même verbe) — évite un aller-retour par actions_crm. */
export async function actionsProches(nom: string, orgId?: string): Promise<string[]> {
  const [mod, verbe = ""] = nom.toLowerCase().split(".");
  const tout = await catalogueListe(orgId);
  const duModule = tout.filter((a) => a.nom.toLowerCase().startsWith(`${mod}.`) || a.module.toLowerCase() === mod.replace(/-/g, "_"));
  const parVerbe = verbe ? tout.filter((a) => a.nom.toLowerCase().includes(verbe)) : [];
  return [...new Set([...parVerbe, ...duModule].map((a) => a.nom))].slice(0, 40);
}

/** Réponse de actions_crm. */
export async function decouvrir(args: Record<string, unknown>, orgId?: string): Promise<unknown> {
  // Seulement les actions permises par le forfait de l'entreprise (audit 2e organisation, M7) ; l'opératrice : toutes.
  const tout = await catalogueListe(orgId);
  const mod = typeof args.module === "string" ? args.module.trim().toLowerCase() : "";
  const mots = typeof args.recherche === "string" ? args.recherche.toLowerCase().split(/\s+/).filter(Boolean) : [];
  if (!mod && !mots.length) {
    const parModule = new Map<string, string[]>();
    for (const a of tout) parModule.set(a.module, [...(parModule.get(a.module) ?? []), a.nom]);
    return {
      total: tout.length,
      consigne: "Appeler actions_crm avec module (ou recherche) pour voir la description et le schéma avant d'exécuter.",
      modules: Object.fromEntries([...parModule].sort(([x], [y]) => x.localeCompare(y))),
    };
  }
  const choisies = tout.filter(
    (a) => (!mod || a.module.toLowerCase() === mod) && mots.every((m) => `${a.nom} ${a.description}`.toLowerCase().includes(m)),
  );
  return {
    nombre: choisies.length,
    actions: choisies.slice(0, 60).map((a) => ({
      action: a.nom,
      module: a.module,
      categorie: a.categorie,
      approbation: estSensible(a),
      description: a.description,
      arguments: schemaPublic(a.schema),
      ...(a.exemple ? { exemple: a.exemple } : {}),
      ...(a.outil ? { outil_dedie: a.outil } : {}),
    })),
    ...(choisies.length > 60 ? { note: "Plus de 60 résultats : préciser module ou recherche." } : {}),
  };
}
