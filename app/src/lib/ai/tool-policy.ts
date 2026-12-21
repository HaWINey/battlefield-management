/**
 * Politique des outils MCP « battlefield » (plan de sécurité, 2026-11-15) : le CODE décide, pas le LLM.
 *
 * NEEDS_APPROVAL = outils qui ENVOIENT quelque chose dehors, touchent à l'ARGENT ou SUPPRIMENT.
 * Appelés par MCP (OAuth claude.ai/Cowork OU jeton MCP : Assistant IA, Jarvis), ils n'exécutent RIEN :
 * une ActionEnAttente est créée, l'admin est avisé, et l'outil ne s'exécute qu'après « Approuver » sur
 * /securite/approbations (session SUPERADMIN vérifiée côté serveur). Aucun chemin MCP ne peut approuver,
 * et `confirme=true` rempli par le modèle n'a plus aucune valeur pour ces outils.
 *
 * Liste du plan + ajouts (tableau des 69 outils, audit du 2026-11-15) :
 *  - create_expense, create_supplier_invoice : écritures comptables COMPTABILISÉES (argent), comme
 *    create_client_invoice ; une erreur ne se corrige que par contrepassation ;
 *  - chatbot_activer, chatbot_bot_conversation : changent ce que le bot dit (ou cesse de dire) à de vrais
 *    clients sur Messenger/Instagram — étaient protégés seulement par confirme=true (rempli par le modèle).
 * Non retenus : create_quote_draft / creer_estimation_brouillon / modifier_estimation (brouillons internes,
 * rien ne sort sans send_quote), fichier_vers_postiz (médias seulement, rien de publié), requete_sql
 * (lecture seule par un rôle Postgres dédié), create_lead / update_* (fiches internes).
 */

export const NEEDS_APPROVAL = [
  // Plan
  "send_quote",
  "chatbot_envoyer_message",
  "planifier_publication",
  "create_client_invoice",
  "record_invoice_payment",
  "void_invoice",
  "reverse_journal_entry",
  "update_invoice_date",
  "supprimer_publication",
  // Ajouts (voir l'en-tête)
  "create_expense",
  "create_supplier_invoice",
  "chatbot_activer",
  "chatbot_bot_conversation",
] as const;

const ENSEMBLE = new Set<string>(NEEDS_APPROVAL);

/** L'outil exige-t-il l'approbation de l'admin ? */
export function besoinApprobation(nom: string): boolean {
  return ENSEMBLE.has(nom);
}

/** Arguments que le modèle ne peut pas fournir lui-même (la confirmation, c'est l'approbation). */
export const ARGUMENTS_RESERVES = ["confirme"] as const;

/** Arguments enregistrés : copie JSON propre, sans les arguments réservés. */
export function argumentsEnregistres(args: Record<string, unknown>): Record<string, unknown> {
  const copie = JSON.parse(JSON.stringify(args ?? {})) as Record<string, unknown>;
  for (const k of ARGUMENTS_RESERVES) delete copie[k];
  return copie;
}

/** Une demande non décidée expire après ce délai (L'admin, 2026-12-10 : 12 h, avant 7 jours). */
export const EXPIRATION_MS = 12 * 3_600_000;
export const EXPIRATION_LIBELLE = "12 h";

/** Phrase ajoutée à la description des outils sensibles (tools/list). */
export const NOTE_APPROBATION =
  " ⚠ APPROBATION DE ADMIN REQUISE : l'appel n'exécute rien, il crée une demande en attente (CRM → Approbations IA) ; l'admin approuve ou refuse lui-même. Le paramètre confirme est ignoré.";
