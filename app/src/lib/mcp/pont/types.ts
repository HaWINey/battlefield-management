/**
 * Pont MCP → actions du CRM (plan 18, docs/plan/18-mcp-complet.md).
 *
 * Une entrée du catalogue décrit UNE action du CRM pour Claude : description, schéma JSON des arguments, catégorie
 * (qui décide de l'approbation) et `appeler`, qui convertit les arguments JSON vers la signature de l'action
 * (souvent un FormData) et appelle la fonction EXPORTÉE du CRM. Le contrôle de rôle, la fonction du module (R6), le
 * journal et les effets de bord restent ceux de l'action : le pont ne réécrit aucune logique.
 *
 * Refus par défaut : une action absente du catalogue n'est pas pilotable par le MCP.
 */
import type { SessionUser } from "@/lib/session";

/**
 * - lecture : ne change rien ;
 * - interne : crée / modifie une fiche interne, rien ne sort du CRM ;
 * - sortant : envoie quelque chose dehors (texto, courriel, publication, lien, invitation) → APPROBATION ;
 * - argent : facture, paiement, écriture comptable, prix envoyé → APPROBATION ;
 * - suppression : supprime / annule de façon difficile à défaire → APPROBATION.
 */
export type CategorieAction = "lecture" | "interne" | "sortant" | "argent" | "suppression";

export const CATEGORIES_SENSIBLES: ReadonlySet<CategorieAction> = new Set(["sortant", "argent", "suppression"]);

export interface ActionMcp {
  /** Identifiant stable, « module.verbe » (de préférence le `nom` de action() de l'action appelée). */
  nom: string;
  /** Module du CRM (leads, clients, agenda…), pour la recherche par `actions_crm`. */
  module: string;
  description: string;
  categorie: CategorieAction;
  /** Schéma JSON (type: object) des arguments. */
  schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  /** Appelle l'action (ou la lecture) du CRM. L'utilisateur courant est l'acteur MCP (lib/mcp/acteur.ts). */
  appeler: (a: Record<string, unknown>) => Promise<unknown>;
  /**
   * Exemple d'arguments COMPLET (montré par actions_crm à côté du schéma) : pour les actions au schéma riche, Claude
   * copie la forme au lieu de deviner.
   */
  exemple?: Record<string, unknown>;
  /** Outil MCP dédié (nom snake_case) en plus de executer_action_crm : réservé aux actions les plus utilisées. */
  outil?: string;
  /**
   * Interface MCP Apps (extension io.modelcontextprotocol/ui) : ressource « ui:// » affichée par l'hôte avec le
   * résultat de l'outil ; visibility ["app"] = outil appelable seulement par l'interface (caché au modèle).
   */
  ui?: { resourceUri: string; visibility?: ("model" | "app")[] };
  /**
   * Action qui utilise les comptes / intégrations de l'opératrice (Exemple) : invisible et refusée pour toute autre
   * entreprise (comme OUTILS_OPERATEUR de serveur.ts).
   */
  operateurSeulement?: boolean;
  /**
   * Plan 20 : touche la BANQUE (comptes, transactions, rapprochement). Chez Exemple : l'administrateur désigné seulement
   * (lib/finances-privees) — refusée au jeton MCP local et à tout autre compte, avant même la demande d'approbation.
   */
  banquePrivee?: true;
  /** Approbation de l'admin exigée même si la catégorie ne l'impose pas (ex. ouvrir une ville aux vendeurs). */
  approbation?: true;
  /**
   * Action soumise à approbation : aperçu calculé AU MOMENT DE LA DEMANDE (lecture seulement, avec le rôle de l'acteur)
   * et enregistré dans l'ActionEnAttente sous `apercu`, pour que l'admin voie exactement ce qui partira. Un aperçu
   * { ok: false } refuse la demande. `appeler` ignore ce champ.
   */
  apercuApprobation?: (a: Record<string, unknown>) => Promise<unknown>;
}

// ── Aides pour écrire `appeler` ───────────────────────────────────────────────

export const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const strOu = (v: unknown): string | undefined => (str(v) ? str(v) : undefined);
export const nombre = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
export const booleen = (v: unknown): boolean => v === true || v === "true" || v === 1 || v === "1" || v === "on";
export const liste = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);

/**
 * FormData depuis un objet JSON : string/number tels quels, booléen → "on" (case cochée) ou absent, tableau → valeurs
 * répétées, objet → JSON. `undefined` / `null` → champ absent.
 */
export function fd(champs: Record<string, unknown>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) {
    if (v === undefined || v === null) continue;
    if (typeof v === "boolean") {
      if (v) f.append(k, "on");
    } else if (Array.isArray(v)) {
      for (const x of v) f.append(k, typeof x === "object" ? JSON.stringify(x) : String(x));
    } else if (typeof v === "object") f.append(k, JSON.stringify(v));
    else f.append(k, String(v));
  }
  return f;
}

/** Copie les clés présentes de `a` (noms identiques) — pratique pour les formulaires aux champs simples. */
export function choisir(a: Record<string, unknown>, cles: string[]): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const k of cles) if (a[k] !== undefined && a[k] !== null && a[k] !== "") o[k] = a[k];
  return o;
}

/**
 * Marque posée par S.dateHeure : avant `appeler`, executerAction lit la valeur en heure de Québec (lireDateHeureQuebec).
 * Une date-heure « nue » (2026-11-24T14:00) devient l'instant UTC de 14 h à Québec ; une valeur avec Z / ±hh:mm ou
 * une date seule passe telle quelle. Correction centrale (L1-08) : le conteneur est en UTC.
 */
export const MARQUE_HEURE_QUEBEC = "x-heure-quebec";

/** Schéma tel qu'il sort vers le connecteur : sans la marque interne (un client MCP strict peut refuser une clé inconnue). */
export function schemaPublic<T extends { properties: Record<string, unknown> }>(schema: T): T {
  const properties: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(schema.properties ?? {})) {
    if (p && typeof p === "object" && MARQUE_HEURE_QUEBEC in (p as Record<string, unknown>)) {
      const copie = { ...(p as Record<string, unknown>) };
      delete copie[MARQUE_HEURE_QUEBEC];
      properties[k] = copie;
    } else properties[k] = p;
  }
  return { ...schema, properties };
}

/** Schémas courts. */
export const S = {
  id: (description = "Identifiant") => ({ type: "string", description }),
  texte: (description: string) => ({ type: "string", description }),
  nombre: (description: string) => ({ type: "number", description }),
  bool: (description: string) => ({ type: "boolean", description }),
  date: (description = "Date AAAA-MM-JJ") => ({ type: "string", description }),
  dateHeure: (description = "Date et heure ISO, heure de Québec (ex. 2026-11-24T14:00)") => ({ type: "string", description, [MARQUE_HEURE_QUEBEC]: true }),
  choix: (valeurs: readonly string[], description = "") => ({ type: "string", enum: [...valeurs], description }),
  liste: (description: string) => ({ type: "array", items: { type: "string" }, description }),
  objet: (description: string) => ({ type: "object", description }),
};

/** Lecture sans action() : exige un rôle (redirection = refus) avec l'utilisateur courant (acteur MCP). */
export async function exigerRole(...roles: SessionUser["role"][]): Promise<SessionUser> {
  const { requireRole } = await import("@/lib/session");
  return requireRole(...roles);
}
