import type { Role } from "@prisma/client";

export type IconName =
  | "service"
  | "permis"
  | "dashboard"
  | "contacts"
  | "clients"
  | "leads"
  | "conversations"
  | "projets"
  | "devis"
  | "planification"
  | "documents"
  | "rendus"
  | "soustraitants"
  | "referencement"
  | "campagnes"
  | "users"
  | "journal"
  | "pointage"
  | "equipe"
  | "comptabilite"
  | "analytique"
  | "siteweb"
  | "scanner"
  | "marketing"
  | "gmail"
  | "terminal"
  | "chat"
  | "publier"
  | "fournisseurs"
  | "catalogue"
  | "console"
  | "terrain"
  | "porteAPorte"
  | "configurateur";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  roles: Role[];
  /** Affiché dans la barre de navigation mobile (bottom-nav) du terrain. */
  mobile?: boolean;
  /**
   * Libellé de la barre du bas du téléphone (L3-01), quand `label` a plus d'un mot : la barre affichait le 1er mot
   * seulement (« Mon », « En », « Ma »). Le menu latéral garde `label`.
   */
  libelleCourt?: string;
  /** Groupe visuel dans la barre latérale (petit intertitre). */
  group?: string;
  /** Page fusionnée dans une section : pas d'entrée propre au menu, un onglet de la section. */
  section?: SectionCle;
  /** Entrée de menu d'une section : active sur chacune de ces pages. */
  actifPour?: string[];
  /** Pastilles « nouveau » additionnées sur cette entrée (clés de lib/pastilles.ts). */
  pastilles?: string[];
}

export type SectionCle = "ventes" | "marketing";

/** Pages fusionnées : UNE entrée de menu, et des onglets en tête de chaque page. */
export const SECTIONS: Record<SectionCle, { label: string; icon: IconName; href: string; pastilles?: string[] }> = {
  ventes: { label: "Ventes & partenaires", icon: "referencement", href: "/ventes", pastilles: ["ventes"] },
  marketing: { label: "Marketing & analyse", icon: "marketing", href: "/marketing-analyse", pastilles: ["rendement"] },
};

const ALL: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD"];
const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];
// Rôles ajoutés à l'étape 0 (R10) : menu minimal, accès refusé par défaut ailleurs.
const ALL_ET_NOUVEAUX: Role[] = [...ALL, "CHARGE_PROJET", "COMPTABLE"];
const CHANTIER: Role[] = [...ALL, "CHARGE_PROJET"];

export const navItems: NavItem[] = [
  // Chargé de projet : pas de tableau de bord (données de toute l'entreprise) ; son accueil est /projets.
  { href: "/dashboard", label: "Tableau de bord", libelleCourt: "Tableau", icon: "dashboard", roles: [...ALL, "COMPTABLE"], mobile: true },
  { href: "/chat", label: "Chat", icon: "chat", roles: CHANTIER, mobile: true },
  // L3-04 : l'entrée reste allumée sur les fiches qu'elle ouvre (lead, soumission, estimation, fiche de mesures,
  // conversation, rendu). Les pages d'une section plus précise (/devis/a-signer, /leads/entonnoir…) gagnent (entreeActive).
  { href: "/clients?tab=leads", label: "Clients", icon: "contacts", roles: BUREAU, pastilles: ["leads", "conversations", "devis"], actifPour: ["/clients", "/leads", "/devis", "/estimations", "/fiches", "/conversations", "/rendus"] },
  // L4-06 : boîte « À répondre » (/messages), juste sous Clients ; pastille = nombre de fils qui attendent une réponse.
  // Nom et place définitifs dans le menu : décision de l'admin en attente (§4.9), aucune autre entrée n'a bougé.
  { href: "/messages", label: "Messages", icon: "conversations", roles: BUREAU, pastilles: ["messages"] },
  // Configurateurs 3D (cuisine, salle de bain) : liste, éditeur (mesures, glisser), notes, envoi au client.
  { href: "/configurateurs", label: "Configurateurs 3D", icon: "configurateur", roles: BUREAU },
  // Estimations et Rendus IA : dans Clients (onglet Estimations, étapes des fiches) depuis le 2026-11-21.
  // Gestion du porte-à-porte (plan 18) : territoires, équipe, statistiques, commissions.
  { href: "/porte-a-porte", label: "Porte-à-porte", icon: "porteAPorte", roles: BUREAU },
  { href: "/comptabilite", label: "Comptabilité", icon: "comptabilite", roles: [...BUREAU, "COMPTABLE"] },
  // Scanner de factures (2026-12-17) : entrée à lui, juste sous Comptabilité, avec le nombre de reçus à valider.
  { href: "/scanner", label: "Scanner de reçus", icon: "scanner", roles: [...BUREAU, "COMPTABLE"], pastilles: ["scanner"] },
  { href: "/admin/leads", label: "Prospection", icon: "leads", roles: ["SUPERADMIN", "ADMIN"], section: "ventes" },
  { href: "/admin/permis", label: "Permis (Québec)", icon: "permis", roles: ["SUPERADMIN", "ADMIN"], section: "ventes" },
  { href: "/devis/a-signer", label: "Soumissions à signer", icon: "devis", roles: BUREAU, section: "ventes" },
  { href: "/referencement", label: "Référencement", icon: "referencement", roles: BUREAU, section: "ventes" },
  { href: "/sous-traitants", label: "Sous-traitants", icon: "soustraitants", roles: BUREAU, section: "ventes" },
  { href: "/fournisseurs", label: "Fournisseurs", icon: "fournisseurs", roles: BUREAU, section: "ventes" },
  { href: "/catalogue", label: "Catalogue matériaux", icon: "catalogue", roles: BUREAU, section: "ventes" },
  // « Fournisseurs et prix » (onglets communs, components/prix/onglets-prix.tsx) : la bibliothèque suit Fournisseurs et Catalogue.
  { href: "/estimations/bibliotheque", label: "Bibliothèque et prix", icon: "devis", roles: BUREAU, section: "ventes" },
  // L9-03 : calculateur de vrac (terrassement), onglet de Ventes juste après la bibliothèque (aucune entrée de menu ajoutée).
  { href: "/terrassement/calculateur", label: "Calculateur de vrac", icon: "devis", roles: BUREAU, section: "ventes" },
  { href: "/campagnes", label: "Campagnes", icon: "campagnes", roles: BUREAU, section: "ventes" },
  { href: "/marketing", label: "Marketing", icon: "marketing", roles: BUREAU, section: "marketing" },
  { href: "/pubs", label: "Pubs", icon: "marketing", roles: BUREAU, section: "marketing" },
  { href: "/site-web", label: "Site web", icon: "siteweb", roles: BUREAU, section: "marketing" },
  { href: "/analytique", label: "Analytique", icon: "analytique", roles: BUREAU, section: "marketing" },
  { href: "/leads/entonnoir", label: "Entonnoir des leads", icon: "analytique", roles: BUREAU, section: "marketing" },
  { href: "/publier", label: "Publier & chatbot", icon: "publier", roles: BUREAU, section: "marketing" },
  // L7-02 : page Rendement (de la dépense au contrat signé). Nom et place définitifs : décision de l'admin en attente (§4.9) ;
  // aucune autre entrée n'a bougé.
  { href: "/rendement", label: "Rendement", icon: "analytique", roles: BUREAU, section: "marketing", pastilles: ["rendement"] },
  { href: "/projets", label: "Projets", icon: "projets", roles: ALL_ET_NOUVEAUX, mobile: true, group: "Chantiers" },
  { href: "/planification", label: "Planification", icon: "planification", roles: ALL, mobile: true, group: "Chantiers" },
  { href: "/documents", label: "Fichiers", icon: "documents", roles: ALL, group: "Chantiers" },
  { href: "/service", label: "Service après-vente", icon: "service", roles: BUREAU, group: "Chantiers" },
  { href: "/equipe", label: "Équipe", icon: "equipe", roles: BUREAU, group: "Chantiers" },
  { href: "/m/jour", label: "Ma journée", libelleCourt: "Journée", icon: "planification", roles: ["FIELD"], mobile: true, group: "Chantiers" },
  { href: "/pointage", label: "Pointage", icon: "pointage", roles: ["FIELD"], mobile: true, group: "Chantiers" },
  // Module Camions et santé-sécurité (2026-12-11) : portail téléphone de l'employé + pages du bureau.
  { href: "/m/camion", label: "Mon camion", libelleCourt: "Camion", icon: "equipe", roles: ALL, mobile: true, group: "Chantiers" },
  // Scanner de factures (2026-12-17) : reçus du terrain. Hors de la barre du bas (le choix des cases attend l'admin).
  { href: "/m/recu", label: "Envoyer un reçu", libelleCourt: "Reçu", icon: "scanner", roles: ["FIELD", "CHARGE_PROJET"], group: "Chantiers" },
  // Vague 21 (L9-07) : feuille de temps d'équipe (heures + quantités posées). Hors de la barre du bas (le choix des cases attend l'admin).
  { href: "/m/feuille", label: "Feuille d'équipe", libelleCourt: "Feuille", icon: "pointage", roles: ["FIELD", "CHARGE_PROJET"], group: "Chantiers" },
  { href: "/m/sst", label: "Santé-sécurité", icon: "permis", roles: ["FIELD"], mobile: true, group: "Chantiers" },
  { href: "/m/urgence", label: "En cas d'urgence", libelleCourt: "Urgence", icon: "service", roles: ALL, mobile: true, group: "Chantiers" },
  // Vague 18 : widgets de l'employé (hors de la barre du bas : le choix des cases attend l'admin).
  { href: "/m/widgets", label: "Mes widgets", libelleCourt: "Widgets", icon: "dashboard", roles: ["FIELD"], group: "Chantiers" },
  { href: "/sante-securite", label: "Santé-sécurité", icon: "permis", roles: BUREAU, group: "Chantiers" },
  // Vague 18 : widgets (planche de chacun). Hors de la barre du bas (le choix des cases attend l'admin).
  { href: "/widgets", label: "Mes widgets", icon: "dashboard", roles: [...BUREAU, "CHARGE_PROJET", "COMPTABLE"] },
  // Porte-à-porte (plan 18, T1.1) : le vendeur n'a que son appli terrain (gestion : /porte-a-porte, plus haut).
  { href: "/terrain", label: "Ma tournée", libelleCourt: "Tournée", icon: "terrain", roles: ["VENDEUR_PAP"], mobile: true },
  // Ancien groupe « Administration » (Journal, Utilisateurs, Entreprise, Sécurité, Gmail, Approbations IA, Terminal) :
  // derrière l'engrenage, fenêtre Réglages (lib/reglages/onglets.ts).
];

function cheminDe(href: string): string {
  return href.split("?")[0];
}

/** Le chemin est-il celui du lien (ou une de ses sous-pages) ? */
export function cheminCorrespond(pathname: string, href: string): boolean {
  const c = cheminDe(href);
  return pathname === c || pathname.startsWith(c + "/");
}

/** Pages d'une section visibles pour ce rôle, dans l'ordre des onglets. */
export function pagesDeSection(role: Role, cle: SectionCle, masques: readonly string[] = []): NavItem[] {
  return navItems.filter((i) => i.section === cle && i.roles.includes(role) && !masques.includes(i.href));
}

/**
 * Menu du rôle : les pages fusionnées sont remplacées par UNE entrée de section
 * (à la place de leur 1re page), active sur toutes ses pages.
 */
export function navForRole(role: Role, masques: readonly string[] = []): NavItem[] {
  const menu: NavItem[] = [];
  const vues = new Set<SectionCle>();
  for (const i of navItems) {
    if (!i.roles.includes(role) || masques.includes(i.href)) continue;
    if (!i.section) { menu.push(i); continue; }
    if (vues.has(i.section)) continue;
    vues.add(i.section);
    const s = SECTIONS[i.section];
    menu.push({ href: s.href, label: s.label, icon: s.icon, roles: [role], pastilles: s.pastilles, actifPour: [s.href, ...pagesDeSection(role, i.section, masques).map((p) => p.href)] });
  }
  return menu;
}

/**
 * Page détaillée d'une section fusionnée (ancienne page : /referencement, /site-web…) :
 * renvoie la page fusionnée pour afficher « ← Ventes & partenaires ». Null sur la page
 * fusionnée elle-même, ailleurs, ou si le rôle n'a aucune page de la section.
 */
export function retourSection(role: Role, pathname: string): { label: string; href: string } | null {
  const ici = navItems.find((i) => i.section && cheminCorrespond(pathname, i.href));
  if (!ici?.section || !ici.roles.includes(role)) return null;
  const s = SECTIONS[ici.section];
  return { label: s.label, href: s.href };
}

/** Chemins qui allument une entrée : ses `actifPour` s'il y en a, sinon son lien. */
function cheminsDe(item: Pick<NavItem, "href" | "actifPour">): string[] {
  return item.actifPour ?? [item.href];
}

/**
 * Entrée du menu à allumer pour ce chemin (une seule) : celle dont le chemin correspondant est le plus précis. Ainsi
 * /devis/abc allume Clients (« /devis »), mais /devis/a-signer allume Ventes & partenaires (« /devis/a-signer »).
 */
export function entreeActive(items: readonly Pick<NavItem, "href" | "actifPour">[], pathname: string): string | undefined {
  let meilleur: { href: string; longueur: number } | undefined;
  for (const i of items) {
    for (const h of cheminsDe(i)) {
      const c = cheminDe(h);
      if (!cheminCorrespond(pathname, c)) continue;
      if (!meilleur || c.length > meilleur.longueur) meilleur = { href: i.href, longueur: c.length };
    }
  }
  return meilleur?.href;
}

/** Libellé de la barre du bas du téléphone : court s'il y en a un, sinon le libellé entier (jamais coupé au 1er mot). */
export function libelleBarreBas(item: Pick<NavItem, "label" | "libelleCourt">): string {
  return item.libelleCourt ?? item.label;
}

export function mobileNavForRole(role: Role, masques: readonly string[] = []): NavItem[] {
  return navItems.filter((i) => i.roles.includes(role) && i.mobile && !masques.includes(i.href));
}

/**
 * Pages que l'utilisateur peut retirer de SON menu (Réglages → Pages du menu) : les entrées de son menu, sections
 * fusionnées comprises (une case par entrée). Les liens masqués par l'organisation n'y figurent pas.
 */
export function pagesChoisissables(role: Role, masques: readonly string[] = []): { href: string; label: string; icon: IconName; group?: string }[] {
  return navForRole(role, masques).map(({ href, label, icon, group }) => ({ href, label, icon, group }));
}

/** Garde seulement les liens valides pour ce rôle (sans doublon) : rien d'inconnu n'est enregistré. */
export function nettoyerPagesMasquees(role: Role, liens: readonly unknown[]): string[] {
  const permis = new Set(navForRole(role).map((i) => i.href));
  return [...new Set(liens.filter((l): l is string => typeof l === "string" && permis.has(l)))];
}

export interface CommandePalette {
  /** « Aller à » = page du menu ; « Créer » = formulaire de création. */
  type: "Aller à" | "Créer";
  label: string;
  href: string;
}

const CREATIONS: { label: string; href: string; roles: Role[] }[] = [
  { label: "Nouvelle soumission", href: "/estimations/nouvelle", roles: BUREAU },
  { label: "Nouvelle facture", href: "/comptabilite/factures/nouvelle", roles: [...BUREAU, "COMPTABLE"] },
  { label: "Nouvelle dépense", href: "/comptabilite/depenses/nouvelle", roles: [...BUREAU, "COMPTABLE"] },
  { label: "Nouvelle facture fournisseur", href: "/comptabilite/fournisseurs/nouvelle", roles: [...BUREAU, "COMPTABLE"] },
  { label: "Nouvelle campagne", href: "/campagnes/nouvelle", roles: BUREAU },
];

/**
 * Commandes de la palette de recherche (⌘K) pour ce rôle : toutes ses pages (y compris celles des sections fusionnées,
 * absentes du menu), les réglages, et les créations courantes. Les liens masqués par l'organisation ou l'utilisateur
 * n'y figurent pas.
 */
export function commandesPalette(role: Role, masques: readonly string[] = []): CommandePalette[] {
  const pages: CommandePalette[] = navItems
    .filter((i) => i.roles.includes(role) && !masques.includes(i.href))
    .map((i) => ({ type: "Aller à", label: i.label, href: i.href }));
  const reglages: CommandePalette[] = BUREAU.includes(role) || role === "COMPTABLE" ? [{ type: "Aller à", label: "Réglages", href: "/reglages" }] : [];
  const creer: CommandePalette[] = CREATIONS.filter((c) => c.roles.includes(role)).map((c) => ({ type: "Créer", label: c.label, href: c.href }));
  return [...creer, ...pages, ...reglages];
}
