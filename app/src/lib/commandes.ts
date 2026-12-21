/**
 * Palette ⌘K (L3-07) — créations qui s'ouvrent EN FENÊTRE sur la page courante (lead, client, rendez-vous, tâche),
 * module PUR. Les créations par lien (soumission, facture, dépense…) restent dans `lib/nav.ts` (`commandesPalette`,
 * inchangé : la réorganisation du menu attend la décision de l'admin).
 * Une commande « fenêtre » garde un `href` de repli (page où l'on fait la même chose) : clé d'affichage et repli si
 * l'hôte des créations n'est pas monté.
 */
import type { Role } from "@prisma/client";
import type { CommandePalette } from "@/lib/nav";
import { cheminOnglet, trouverOnglet, type IdOnglet } from "@/lib/reglages/onglets";

export type FenetreCreation = "lead" | "client" | "rdv" | "tache";

/** Événement écouté par l'hôte des créations (`components/creations/hote.tsx`), `detail` = la fenêtre. */
export const EVENEMENT_CREER = "bm-creer";

/** Rôles du bureau : seuls à avoir ces créations (comme les créations de `nav.ts`). */
export const ROLES_CREATIONS_FENETRE: readonly Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];

export interface CommandeFenetre extends CommandePalette {
  type: "Créer";
  fenetre: FenetreCreation;
}

/** `masque` : la création disparaît si l'organisation ou l'utilisateur a masqué cette page du menu. */
const FENETRES: { label: string; fenetre: FenetreCreation; href: string; masque: string }[] = [
  { label: "Nouveau lead", fenetre: "lead", href: "/clients?tab=leads", masque: "/clients?tab=leads" },
  { label: "Nouveau client", fenetre: "client", href: "/clients", masque: "/clients?tab=leads" },
  { label: "Nouveau rendez-vous", fenetre: "rdv", href: "/planification", masque: "/planification" },
  { label: "Nouvelle tâche", fenetre: "tache", href: "/taches", masque: "/taches" },
];

/** Créations en fenêtre de ce rôle (aucune hors bureau : le terrain, le comptable, le vendeur n'en ont pas). */
export function creationsFenetre(role: Role, masques: readonly string[] = []): CommandeFenetre[] {
  if (!ROLES_CREATIONS_FENETRE.includes(role)) return [];
  return FENETRES.filter((f) => !masques.includes(f.masque)).map((f) => ({ type: "Créer", label: f.label, href: f.href, fenetre: f.fenetre }));
}

/** L11-14 : un onglet des Réglages dans ⌘K (« Réglages › Disponibilités »), trouvé aussi par ses mots-clés. */
export interface CommandeReglage extends CommandePalette {
  type: "Aller à";
  motsCles?: string;
}

/**
 * Onglets des Réglages pour ⌘K. Reçoit les onglets DÉJÀ permis (`ongletsVisibles`, calculé côté serveur : rôle,
 * organisation opératrice, fonctions incluses) ; un identifiant inconnu est ignoré.
 */
export function commandesReglages(onglets: readonly { id: IdOnglet; label: string }[]): CommandeReglage[] {
  return onglets.flatMap((o) => {
    const def = trouverOnglet(o.id);
    if (!def) return [];
    return [{ type: "Aller à" as const, label: `Réglages › ${o.label}`, href: cheminOnglet(o.id), ...(def.motsCles?.length ? { motsCles: def.motsCles.join(" ") } : {}) }];
  });
}

/**
 * Toutes les commandes de la palette : créations en fenêtre d'abord, puis celles de `commandesPalette`, puis les onglets
 * des Réglages permis (`reglages`, facultatif).
 */
export function commandesAvecCreations<T extends CommandePalette>(
  role: Role,
  commandes: readonly T[],
  masques: readonly string[] = [],
  reglages: readonly { id: IdOnglet; label: string }[] = [],
): (T | CommandeFenetre | CommandeReglage)[] {
  return [...creationsFenetre(role, masques), ...commandes, ...commandesReglages(reglages)];
}

export function estFenetreCreation(v: unknown): v is FenetreCreation {
  return v === "lead" || v === "client" || v === "rdv" || v === "tache";
}

/** Demande à l'hôte d'ouvrir une fenêtre de création (côté navigateur seulement). */
export function ouvrirCreation(fenetre: FenetreCreation): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENEMENT_CREER, { detail: fenetre }));
}
