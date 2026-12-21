/**
 * Décision de l'admin (2026-12-02) : les COURRIELS et TEXTOS aux leads / clients demandés par l'admin lui-même dans Claude
 * (connecteur OAuth, son compte, entreprise Exemple — même contrôle que la banque privée) partent tout de suite, sans
 * passer par les Approbations IA : « c'est moi qui dis à Claude d'envoyer ». Tout le reste garde l'approbation
 * (argent, suppressions, soumissions, publications, ChatbotX, campagnes, portail), et les appels du jeton MCP
 * (Jarvis, Telegram, automatismes) aussi. Les règles des envois restent (jamais de prix, lien obligatoire…).
 */
export const ENVOIS_DIRECTS_ADMIN: ReadonlySet<string> = new Set([
  "conversations.sendLeadMessage",
  "conversations.sendLeadEmail",
  "conversations.planifierEnvoi",
  "configurateur.envoyer",
  "fiches.envoyerAvisPlanche",
  "leads.donnerNouvelles",
  "leads.updateLeadRdvAvecConfirmation",
  "suivi-client.envoyerLien",
  "agenda.envoyerVideoMaintenant",
  "en-route.projet",
  "en-route.rdv",
]);

export const NOTE_ENVOI_DIRECT = " ⚠ Envoi au client : demandé depuis le compte de l'admin, il part TOUT DE SUITE (aucune approbation) ; sinon (jeton MCP, autre compte), l'appel crée une demande que l'admin approuve dans le CRM.";

/** Même note pour une autre entreprise : approbation par défaut, envoi direct seulement si son réglage l'autorise. */
export const NOTE_ENVOI_DIRECT_ENTREPRISE =
  " ⚠ Envoi au client : crée une demande qu'un administrateur de l'entreprise approuve dans le CRM, sauf pour les comptes autorisés par le réglage « envois directs » de l'entreprise (alors il part tout de suite).";

/**
 * Réglage PAR COMPAGNIE (lib/reglages.ts) : qui peut faire partir ces envois sans approbation (audit 2e organisation, M9).
 * Valeur : liste JSON d'identifiants d'utilisateurs (["u1","u2"]), ou « proprietaire » (le responsable des finances
 * privées dans l'organisation privée, sinon le premier ADMIN / SUPERADMIN actif de la compagnie) ; vide, « aucun » ou
 * « [] » = personne. ABSENT : personne pour toute compagnie (approbation exigée), SAUF l'organisation opératrice, qui
 * garde la décision de l'admin du 2026-12-02 (son compte seulement, même règle que la banque privée) sans écriture en base.
 */
export const CLE_ENVOIS_DIRECTS = "mcp:envois-directs";

/** Lecture pure de la valeur du réglage (testée) : « proprietaire », une liste d'ids, ou personne. */
export function lireValeurEnvoisDirects(valeur: string): { proprietaire: true } | { ids: string[] } {
  const v = valeur.trim();
  if (v.toLowerCase() === "proprietaire" || v.toLowerCase() === "propriétaire") return { proprietaire: true };
  if (!v || v.toLowerCase() === "aucun") return { ids: [] };
  try {
    const j = JSON.parse(v) as unknown;
    if (Array.isArray(j)) return { ids: j.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) };
    if (typeof j === "string") return lireValeurEnvoisDirects(j);
  } catch {
    // Pas du JSON : liste séparée par des virgules.
  }
  return { ids: v.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean) };
}

/** Cet utilisateur (du jeton OAuth) peut-il faire partir un envoi de ENVOIS_DIRECTS_ADMIN sans approbation dans `orgId` ? */
export async function envoiDirectPermis(userId: string, orgId: string): Promise<boolean> {
  const { reglagesDe } = await import("@/lib/reglages");
  const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
  const { peutVoirBanqueDe, estOrgFinancesPrivees, estResponsableFinances } = await import("@/lib/finances-privees/verrou");
  const valeur = await reglagesDe(orgId).lire(CLE_ENVOIS_DIRECTS);
  // Défaut : l'opératrice garde exactement la règle d'avant ; toute autre compagnie, l'approbation.
  if (valeur === null) return orgId === ORG_OPERATEUR_ID ? peutVoirBanqueDe({ id: userId, orgId }) : false;
  const r = lireValeurEnvoisDirects(valeur);
  if ("ids" in r) return r.ids.includes(userId);
  if (estOrgFinancesPrivees(orgId)) return estResponsableFinances({ id: userId, orgId });
  const { prisma } = await import("@/lib/prisma");
  const premier = await prisma.membership.findFirst({
    where: { organizationId: orgId, actif: true, role: { in: ["SUPERADMIN", "ADMIN"] }, user: { active: true } },
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });
  return premier?.userId === userId;
}
