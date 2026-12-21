import type { Role } from "@prisma/client";
import { FEATURES, SANS_LECTURE, fonctionDePage, type CleFonction, type DefinitionFonction } from "@/lib/acces/fonctions";
import { motsDe, simplifier } from "@/lib/recherche/normaliser";

/**
 * Onglets de la fenêtre Réglages (engrenage) — module PUR (aucun accès à la base), importable par les tests et les
 * composants client. Chaque onglet réutilise une page existante (`source`) ; le filtrage (rôle, organisation
 * opératrice, fonction incluse) se fait côté serveur par `ongletsVisibles`, et chaque section revérifie elle-même.
 */

export type IdOnglet =
  | "compte"
  | "menu"
  | "entreprise"
  | "marque"
  | "utilisateurs"
  | "courriel"
  | "disponibilites"
  | "types-travaux"
  | "projets"
  | "integrations"
  | "abonnement"
  | "approbations"
  | "api"
  | "journal"
  | "porte-a-porte"
  | "configurateur"
  | "avance";

/** Nom d'icône (traduit en icône lucide par la fenêtre, côté client). */
export type IconeOnglet = "compte" | "menu" | "entreprise" | "marque" | "utilisateurs" | "courriel" | "disponibilites" | "types" | "integrations" | "abonnement" | "approbations" | "api" | "journal" | "porteAPorte" | "configurateur" | "avance" | "projets";

export interface Onglet {
  id: IdOnglet;
  label: string;
  icone: IconeOnglet;
  /** Rôles qui voient l'onglet (le SUPERADMIN est toujours listé explicitement). */
  roles: Role[];
  /** Rôles à la place de `roles` dans l'organisation opératrice (Exemple). */
  rolesOperatrice?: Role[];
  /** Fonction (module) exigée ; à défaut, celle de la page source (lib/acces/fonctions.ts). */
  fonction?: CleFonction;
  /** Visible seulement dans l'organisation opératrice (Exemple). */
  operatriceSeulement?: boolean;
  /** Page actuelle dont le contenu est repris (ancienne adresse). */
  source: string;
  /** L11-14 : mots qui mènent à l'onglet dans la recherche des Réglages (en plus du libellé ; accents sans importance). */
  motsCles?: readonly string[];
}

const TOUS: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"];
const ADMIN: Role[] = ["SUPERADMIN", "ADMIN"];

export const ONGLETS: readonly Onglet[] = [
  { id: "compte", label: "Mon compte", icone: "compte", roles: TOUS, source: "/securite",
    motsCles: ["profil", "mot de passe", "sécurité", "validation en deux étapes", "double authentification", "connexions", "session"] },
  // Choix personnel des pages affichées dans la barre latérale (par utilisateur, n'interdit aucun accès).
  { id: "menu", label: "Pages du menu", icone: "menu", roles: ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD"], source: "/reglages/menu",
    motsCles: ["menu", "barre latérale", "navigation", "pages affichées", "masquer une page"] },
  { id: "entreprise", label: "Entreprise", icone: "entreprise", roles: ADMIN, source: "/admin/entreprise",
    motsCles: ["compagnie", "adresse", "téléphone", "NEQ", "TPS", "TVQ", "taxes", "numéros", "chèque", "coordonnées"] },
  { id: "marque", label: "Image de marque", icone: "marque", roles: ADMIN, source: "/parametres/marque",
    motsCles: ["logo", "couleurs", "police", "thème", "identité", "guide de marque", "icône"] },
  { id: "utilisateurs", label: "Utilisateurs", icone: "utilisateurs", roles: ADMIN, source: "/admin/utilisateurs",
    motsCles: ["comptes", "employés", "équipe", "rôles", "accès", "permissions", "inviter"] },
  { id: "courriel", label: "Courriel", icone: "courriel", roles: ADMIN, source: "/admin/gmail",
    motsCles: ["gmail", "email", "boîte", "envoi", "signature"] },
  { id: "disponibilites", label: "Disponibilités", icone: "disponibilites", roles: ["SUPERADMIN", "ADMIN", "OFFICE"], fonction: "crm", source: "/agenda",
    motsCles: ["heures", "horaire", "plages", "rendez-vous", "RDV", "créneaux", "agenda", "calendrier"] },
  // Types de travaux des leads (plan 18, T1.6) : couleurs, pictogrammes et mots-clés du classement automatique.
  { id: "types-travaux", label: "Types de travaux", icone: "types", roles: ADMIN, fonction: "crm", source: "/reglages/types-travaux",
    motsCles: ["catégories", "leads", "pictogrammes", "classement", "mots-clés", "couleurs des leads"] },
  // Lot 6 : seuil de l'alerte d'écart de marge du coût projeté (action projets.seuilEcartMarge, ADMIN / OFFICE).
  { id: "projets", label: "Projets", icone: "projets", roles: ["SUPERADMIN", "ADMIN", "OFFICE"], fonction: "projets", source: "/reglages/projets",
    motsCles: ["chantiers", "marge", "écart de marge", "seuil", "coût projeté", "santé des projets", "alerte"] },
  { id: "integrations", label: "Intégrations", icone: "integrations", roles: ADMIN, source: "/parametres/integrations",
    motsCles: ["connexions", "Google", "Meta", "Facebook", "Instagram", "Twilio", "textos", "SMS", "clés", "API"] },
  // La page /parametres/abonnement est ouverte au bureau (lien « Voir Abonnement » des fonctions non incluses).
  { id: "abonnement", label: "Modules & abonnement", icone: "abonnement", roles: ["SUPERADMIN", "ADMIN", "OFFICE"], source: "/parametres/abonnement",
    motsCles: ["forfait", "plan", "fonctions", "modules inclus", "facturation"] },
  // Comme peutApprouverActionsIa : chez Exemple, SUPERADMIN seulement ; ailleurs, aussi l'ADMIN.
  { id: "approbations", label: "Approbations IA", icone: "approbations", roles: ADMIN, rolesOperatrice: ["SUPERADMIN"], source: "/securite/approbations",
    motsCles: ["intelligence artificielle", "Claude", "connecteur", "MCP", "demandes", "approuver"] },
  // API publique /api/v1 (clés) + adresse du connecteur MCP pour Claude / ChatGPT / Grok : administrateurs, connecteur inclus.
  { id: "api", label: "API & connecteurs", icone: "api", roles: ADMIN, fonction: "mcp", source: "/reglages/api",
    motsCles: ["clés", "clé API", "API", "REST", "jeton", "Zapier", "Make", "n8n", "ChatGPT", "Grok", "Claude", "connecteur", "MCP", "intégration"] },
  { id: "journal", label: "Journal", icone: "journal", roles: ADMIN, source: "/admin/journal",
    motsCles: ["historique", "modifications", "activité", "audit", "qui a changé"] },
  // Plan 18 : réglages du porte-à-porte (masqué si la fonction porte_a_porte n'est pas incluse).
  { id: "porte-a-porte", label: "Porte-à-porte", icone: "porteAPorte", roles: ADMIN, fonction: "porte_a_porte", source: "/porte-a-porte",
    motsCles: ["PAP", "territoires", "villes", "vendeurs", "commissions", "terrain"] },
  // Options offertes d'office dans les nouveaux configurateurs 3D, défauts, visibilité client et règles de goût.
  { id: "configurateur", label: "Configurateur 3D", icone: "configurateur", roles: ADMIN, source: "/configurateurs",
    motsCles: ["3D", "options", "cuisine", "armoires", "défauts", "règles de goût"] },
  { id: "avance", label: "Avancé", icone: "avance", roles: ["SUPERADMIN"], operatriceSeulement: true, source: "/terminal",
    motsCles: ["terminal", "console", "serveur"] },
];

export const ONGLET_PAR_DEFAUT: IdOnglet = "compte";

export function cheminOnglet(id: IdOnglet): string {
  return `/reglages/${id}`;
}

export function trouverOnglet(id: string): Onglet | undefined {
  return ONGLETS.find((o) => o.id === id);
}

export interface ContexteOnglets {
  role: Role;
  /** Organisation active = l'opératrice (Exemple) ? */
  operatrice: boolean;
  /** Fonctions de l'organisation (droitsDe(orgId).features) ; absent = tout inclus. */
  fonctions?: Partial<Record<CleFonction, boolean>>;
}

/** Même règle que le menu (lib/acces/menu.ts) : masquée si non incluse ET sans lecture seule. */
function fonctionMasquee(cle: CleFonction, fonctions: Partial<Record<CleFonction, boolean>>): boolean {
  if (fonctions[cle] !== false) return false;
  return SANS_LECTURE.includes(cle) || !(FEATURES[cle] as DefinitionFonction).lectureSeuleSiDesactive;
}

export function ongletVisible(o: Onglet, ctx: ContexteOnglets): boolean {
  if (o.operatriceSeulement && !ctx.operatrice) return false;
  const roles = ctx.operatrice && o.rolesOperatrice ? o.rolesOperatrice : o.roles;
  if (!roles.includes(ctx.role)) return false;
  const cle = o.fonction ?? fonctionDePage(o.source);
  if (cle && ctx.fonctions && fonctionMasquee(cle, ctx.fonctions)) return false;
  return true;
}

export function ongletsVisibles(ctx: ContexteOnglets, onglets: readonly Onglet[] = ONGLETS): Onglet[] {
  return onglets.filter((o) => ongletVisible(o, ctx));
}

/** Texte cherchable d'un onglet (libellé + mots-clés), simplifié une fois : sans accents ni majuscules. */
function texteOnglet(o: { id: IdOnglet; label: string }): string {
  return simplifier([o.label, ...(trouverOnglet(o.id)?.motsCles ?? [])].join(" | "));
}

/**
 * L11-14 : recherche dans la fenêtre Réglages. Chaque mot tapé doit se trouver dans le libellé ou les mots-clés
 * (« dispo », « heures », « courriel » ; accents et majuscules sans importance, même `simplifier` que ⌘K).
 * Reçoit la liste DÉJÀ filtrée par `ongletsVisibles` (rôle) et garde son ordre ; ceux dont le LIBELLÉ correspond
 * passent devant ceux trouvés par un mot-clé. Requête vide : la liste telle quelle.
 */
export function chercherOnglets<T extends { id: IdOnglet; label: string }>(onglets: readonly T[], q: string): T[] {
  const mots = motsDe(q);
  if (!mots.length) return [...onglets];
  const trouves = onglets.filter((o) => { const t = texteOnglet(o); return mots.every((m) => t.includes(m)); });
  const parLibelle = (o: T) => { const l = simplifier(o.label); return mots.every((m) => l.includes(m)) ? 0 : 1; };
  return trouves.map((o, i) => ({ o, i, r: parLibelle(o) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.o);
}
