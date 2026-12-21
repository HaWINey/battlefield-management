import type { Role } from "@prisma/client";

/**
 * Matrice des permissions (étape 0 R10) — SOURCE UNIQUE. Correspondance avec la spec :
 * PROPRIETAIRE = ADMIN (et SUPERADMIN, personnel de la plateforme, qui a tout), BUREAU = OFFICE, TERRAIN = FIELD.
 * Niveaux : "tous" = tout ; "assignes" = seulement ce qui lui est assigné ; "soi" = ses propres données ;
 * "lecture" = lecture seulement ; absent = refusé. Un rôle absent d'une ligne n'a AUCUN accès (refus par défaut).
 */
export type Ressource =
  | "comptabilite.lecture"   // rapports, grand livre, balance
  | "comptabilite.ecriture"  // écritures manuelles, clôture, récurrents, amortissement, banque
  | "factures"               // factures, comptes fournisseurs, paiements, dépenses, fournisseurs
  | "projets"                // projets, soumissions, estimations
  | "terrain"                // pointage, photos, journal de chantier
  | "parametres"             // paramètres de l'entreprise, utilisateurs, modules
  | "porte_a_porte";         // porte-à-porte (plan 18) : territoires, portes, cognages, commissions

export type Niveau = "tous" | "assignes" | "soi" | "lecture";

const MATRICE: Record<Ressource, Partial<Record<Role, Niveau>>> = {
  "comptabilite.lecture": { ADMIN: "tous", OFFICE: "tous", COMPTABLE: "tous" },
  "comptabilite.ecriture": { ADMIN: "tous", COMPTABLE: "tous" },
  factures: { ADMIN: "tous", OFFICE: "tous", COMPTABLE: "tous" },
  projets: { ADMIN: "tous", OFFICE: "tous", CHARGE_PROJET: "assignes", FIELD: "lecture", COMPTABLE: "lecture" },
  terrain: { ADMIN: "tous", OFFICE: "tous", CHARGE_PROJET: "tous", FIELD: "soi", COMPTABLE: "lecture" },
  parametres: { ADMIN: "tous" },
  // Plan 18 T1.1 : le vendeur ne voit que SES territoires, SES portes et SES leads (filtré par lib/pap/acces.ts).
  porte_a_porte: { ADMIN: "tous", OFFICE: "tous", VENDEUR_PAP: "soi" },
};

/** Niveau d'accès d'un rôle à une ressource (null = refusé). SUPERADMIN : tout ; SOUS_TRAITANT : jamais (portail). */
export function niveau(role: Role, ressource: Ressource): Niveau | null {
  if (role === "SUPERADMIN") return "tous";
  if (role === "SOUS_TRAITANT") return null;
  return MATRICE[ressource][role] ?? null;
}

/** can(user, action, ressource) : « ecrire » exige un niveau autre que lecture. */
export function can(user: { role: Role }, action: "lire" | "ecrire", ressource: Ressource): boolean {
  const n = niveau(user.role, ressource);
  if (!n) return false;
  return action === "lire" || n !== "lecture";
}

/** Rôles autorisés pour une action serveur (`action({ roles: rolesPour(...) })`). */
export function rolesPour(ressource: Ressource, action: "lire" | "ecrire" = "ecrire"): Role[] {
  return (Object.keys(MATRICE[ressource]) as Role[]).filter((r) => can({ role: r }, action, ressource));
}

/**
 * Pages permises aux rôles ajoutés à l'étape 0 (liste blanche du middleware, comme le portail) :
 * tout le reste de l'app leur est refusé, même par URL directe. La 1re page de la liste est l'accueil
 * du rôle (renvoi après un refus). CHARGE_PROJET n'a pas le tableau de bord : il montre des données de
 * toute l'entreprise (clients récents, soumissions, projets) qui ne sont pas filtrées par projet assigné.
 */
export const PAGES_PAR_ROLE: Partial<Record<Role, readonly string[]>> = {
  // Planification et Documents montrent tous les projets : à ouvrir quand ils filtreront par projet assigné.
  // /m/achats : vue magasin de la liste d'achat d'un projet (module 16), filtrée par projet assigné.
  // /m/rapport, /m/deficiences : rapport de fin de journée et retouches d'un projet (lot 6), projet assigné vérifié par la page.
  // /m/conception : conception 3D signée d'un projet (I2), projet assigné vérifié par la page.
  // /m/recu : reçus du terrain (scanner de factures), chantier visible vérifié par /api/m/recu.
  // /widgets, /m/widgets (vague 18) : planche de widgets de chacun ; chaque widget revérifie rôle et forfait.
  // /m/feuille (vague 21) : feuille d'équipe ; projet assigné (chargé) ou affectation du jour (terrain) vérifiés par la page et les actions.
  CHARGE_PROJET: ["/projets", "/chat", "/securite", "/reglages/compte", "/m/achats", "/m/rapport", "/m/deficiences", "/m/conception", "/m/recu", "/widgets", "/m/feuille"],
  COMPTABLE: ["/dashboard", "/comptabilite", "/scanner", "/projets", "/securite", "/reglages/compte", "/widgets"],
  // Plan 18 T1.1 : appli terrain seulement (accueil /terrain). Aucune page du CRM, même par URL directe.
  VENDEUR_PAP: ["/terrain", "/securite", "/reglages/compte"],
  // Module Camions et santé-sécurité (2026-12-11) : le terrain n'a que son portail téléphone (accueil Ma journée),
  // le pointage et le chat. Aucune page du CRM (soumissions, clients, finances), même par URL directe.
  // /m/machine (L9-05) : page du QR collé sur une machine ; la machine est cherchée dans l'organisation de la session.
  FIELD: ["/m/jour", "/m/camion", "/m/sst", "/m/urgence", "/m/rapport", "/m/deficiences", "/m/achats", "/m/conception", "/m/recu", "/pointage", "/chat", "/securite", "/reglages/compte", "/m/widgets", "/m/feuille", "/m/machine"],
};

/**
 * API permises à ces mêmes rôles (refus par défaut, 403). Chaque route listée filtre elle-même
 * (projets assignés : /api/files et /api/search). Les autres rôles gardent le comportement d'avant
 * (chaque route juge seule).
 */
export const API_PAR_ROLE: Partial<Record<Role, readonly string[]>> = {
  // /api/projets : PDF de la liste d'achat et aperçu du courriel (module 16) ; chaque route vérifie le projet assigné.
  // /api/upload : photos du terrain, dans un projet assigné seulement (envoiFichierPermis).
  // /api/notifications : cloche (L3-03), lecture par GET ; chacun lit les siennes.
  // /api/terrain : envois de la file hors ligne du téléphone (lot 5 : rapport, imprévu, déficience, photo, pointage) ;
  // chaque route revérifie l'action « connecte » du rôle et le projet assigné (lib/projects/terrain-api.ts).
  CHARGE_PROJET: ["/api/auth", "/api/chat", "/api/pastilles", "/api/notifications", "/api/files", "/api/search", "/api/marque", "/api/session", "/api/retroaction", "/api/projets", "/api/upload", "/api/m/recu", "/api/terrain"],
  COMPTABLE: ["/api/auth", "/api/chat", "/api/pastilles", "/api/notifications", "/api/files", "/api/search", "/api/marque", "/api/session", "/api/retroaction", "/api/export/facture", "/api/export/devis", "/api/export/compta", "/api/export/rapport", "/api/ai/comptable", "/api/ai/depense-scan", "/api/upload"],
  // Plan 18 T1.1 : API du porte-à-porte seulement (sauf les routes de gestion, API_REFUSEES_PAR_ROLE). Chaque route
  // /api/pap filtre en plus par vendeur (ses territoires, ses leads).
  VENDEUR_PAP: ["/api/auth", "/api/session", "/api/marque", "/api/notifications", "/api/pap"],
  // Liste blanche d'API du terrain (ISO-ROLE-21) : écrite (branche audit-corrections) mais RETENUE hors production tant
  // que le terrain n'a pas été essayé sur un vrai téléphone (une route oubliée casserait l'appli des employés).
};

/**
 * Routes refusées à un rôle MÊME si un préfixe de API_PAR_ROLE les couvre (gestion du porte-à-porte : équipe, statistiques
 * globales, commissions des autres, rapport de paie). Les routes elles-mêmes revérifient le rôle (403).
 */
export const API_REFUSEES_PAR_ROLE: Partial<Record<Role, readonly string[]>> = {
  VENDEUR_PAP: ["/api/pap/equipe", "/api/pap/stats", "/api/pap/commissions/rapport", "/api/pap/commissions/approuver", "/api/pap/commissions/payer"],
};

/**
 * Actions serveur « connecte » (tout utilisateur connecté) permises à ces rôles : les autres leur sont
 * refusées par `action()` (une action s'appelle par POST depuis n'importe quelle page permise, la liste
 * blanche des pages ne suffit donc pas). Préfixe terminé par « . » = toutes les actions du module.
 * Celles qui touchent un projet vérifient en plus le projet assigné (lib/securite/acces-projet.ts).
 */
export const ACTIONS_CONNECTE_PAR_ROLE: Partial<Record<Role, readonly string[]>> = {
  CHARGE_PROJET: [
    // Cloche des notifications : chacun les siennes.
    "notifications.",
    "securite.",
    "projets.createDailyLog",
    "projets.addProjectActivity",
    // « En route » : texto au client du chantier (projet assigné seulement, vérifié par l'action).
    "en-route.projet",
    // Lot 6 « sur le chantier » : rapport de fin de journée, déficiences, imprévu (projet assigné, vérifié par chaque action).
    "terrain-projet.",
    // Lot 8 (L8-02) : feuille de sélections (projet assigné, vérifié par chaque action ; montants : finances).
    "selections.",
    "schedule.setTaskProgress",
    "taches.createTodo",
    "taches.updateTodo",
    "taches.setTodoStatus",
    "taches.deleteTodo",
  ],
  COMPTABLE: ["notifications.", "securite.", "dashboard.weather.", "dashboard.a-faire."],
  // Plan 18 T1.1 : seulement les actions prévues pour le vendeur (préfixes explicites). Les actions de gestion
  // (pap.territoires., pap.reglages., pap.vendeurs., pap.commissions.) exigent ADMIN/OFFICE par leur liste de rôles.
  VENDEUR_PAP: ["notifications.", "securite.", "pap.terrain."],
};

/** Durée maximale d'une session par rôle (plan 18 §8 : vendeur porte-à-porte = 12 h). Absent = durée normale. */
export const DUREE_SESSION_MAX_MS: Partial<Record<Role, number>> = { VENDEUR_PAP: 12 * 3600_000 };

/** true si la session a dépassé la durée maximale de son rôle (heure de connexion inconnue = jeton d'avant : expirée). */
export function sessionExpiree(user: { role?: string; connecteLe?: number } | undefined, maintenant: number): boolean {
  const max = user?.role ? DUREE_SESSION_MAX_MS[user.role as Role] : undefined;
  if (!max) return false;
  if (typeof user?.connecteLe !== "number") return true;
  return maintenant - user.connecteLe > max;
}

function dansListe(liste: readonly string[], chemin: string): boolean {
  return liste.some((p) => chemin === p || chemin.startsWith(`${p}/`));
}

/** true si la page est permise au rôle (rôles sans liste : pas de restriction ici). */
export function pagePermise(role: string | undefined, chemin: string): boolean {
  const liste = role ? PAGES_PAR_ROLE[role as Role] : undefined;
  if (!liste) return true;
  return dansListe(liste, chemin);
}

/** Page d'accueil du rôle (renvoi quand une page est refusée) : la 1re de sa liste, sinon /dashboard. */
export function accueilDuRole(role: string | undefined): string {
  const liste = role ? PAGES_PAR_ROLE[role as Role] : undefined;
  return liste?.[0] ?? "/dashboard";
}

/** true si l'API est permise au rôle (rôles sans liste : pas de restriction ici). */
export function apiPermise(role: string | undefined, chemin: string): boolean {
  const refusees = role ? API_REFUSEES_PAR_ROLE[role as Role] : undefined;
  if (refusees && dansListe(refusees, chemin)) return false;
  const liste = role ? API_PAR_ROLE[role as Role] : undefined;
  if (!liste) return true;
  return dansListe(liste, chemin);
}

/** true si l'action « connecte » `nom` est permise au rôle (rôles sans liste : toutes). */
export function actionConnectePermise(role: string | undefined, nom: string): boolean {
  const liste = role ? ACTIONS_CONNECTE_PAR_ROLE[role as Role] : undefined;
  if (!liste) return true;
  return liste.some((p) => (p.endsWith(".") ? nom.startsWith(p) : nom === p));
}

/** Filtre Prisma des projets visibles : CHARGE_PROJET = ceux dont il est responsable. */
export function filtreProjetsVisibles(user: { id: string; role: Role }): { responsableId?: string } {
  return niveau(user.role, "projets") === "assignes" ? { responsableId: user.id } : {};
}

/** Accès refusé par la matrice (projet non assigné, donnée d'un autre employé) : message affichable. */
export class AccesRefuse extends Error {
  constructor(message = "Accès refusé : cet élément ne vous est pas assigné.") {
    super(message);
    this.name = "AccesRefuse";
  }
}
