/**
 * Navigation du module Comptabilité façon QuickBooks : 6 centres, chacun avec ses sous-onglets.
 * Module neutre (ni « use client » ni « use server ») : lu par la barre de navigation et par les tests.
 */

export interface SousOnglet {
  href: string;
  label: string;
  /** Actif seulement sur l'adresse exacte (sinon : l'adresse et tout ce qui est en dessous). */
  exact?: boolean;
}

export interface Centre {
  cle: "tableau" | "ventes" | "achats" | "banque" | "rapports" | "taxes";
  label: string;
  href: string;
  exact?: boolean;
  sous: SousOnglet[];
}

export const CENTRES: Centre[] = [
  { cle: "tableau", label: "Tableau de bord", href: "/comptabilite", exact: true, sous: [] },
  {
    cle: "ventes",
    label: "Ventes",
    href: "/comptabilite/factures",
    sous: [
      { href: "/comptabilite/factures", label: "Factures" },
      { href: "/comptabilite/ventes/paiements", label: "Paiements reçus" },
      { href: "/comptabilite/ventes/clients", label: "Clients" },
    ],
  },
  {
    cle: "achats",
    label: "Achats",
    href: "/comptabilite/depenses",
    sous: [
      { href: "/comptabilite/depenses", label: "Dépenses" },
      { href: "/comptabilite/fournisseurs", label: "Factures fournisseurs" },
      { href: "/comptabilite/achats/paiements", label: "Paiements émis" },
      { href: "/comptabilite/achats/fournisseurs", label: "Fournisseurs" },
      { href: "/comptabilite/recurrents", label: "Récurrents" },
      { href: "/comptabilite/vehicules", label: "Véhicules" },
    ],
  },
  {
    cle: "banque",
    label: "Banque",
    href: "/comptabilite/banque",
    sous: [
      { href: "/comptabilite/banque", label: "Comptes", exact: true },
      { href: "/comptabilite/banque/classer", label: "À classer" },
      { href: "/comptabilite/banque/tresorerie", label: "Trésorerie" },
      { href: "/comptabilite/banque/payer", label: "Virements et paiements" },
      { href: "/comptabilite/connexions", label: "Connexions" },
    ],
  },
  {
    cle: "rapports",
    label: "Rapports",
    href: "/comptabilite/rapports",
    sous: [
      { href: "/comptabilite/rapports", label: "Tous les rapports", exact: true },
      { href: "/comptabilite/rapports/resultats", label: "Résultats" },
      { href: "/comptabilite/rapports/bilan", label: "Bilan" },
      { href: "/comptabilite/rapports/depenses-categorie", label: "Dépenses" },
      { href: "/comptabilite/rapports/ventes-client", label: "Ventes" },
      { href: "/comptabilite/rapports/grand-livre", label: "Grand livre" },
    ],
  },
  {
    cle: "taxes",
    label: "Taxes et comptable",
    href: "/comptabilite/taxes",
    sous: [
      { href: "/comptabilite/taxes", label: "TPS/TVQ" },
      { href: "/comptabilite/plan-comptable", label: "Plan comptable" },
      { href: "/comptabilite/journal", label: "Journal" },
      { href: "/comptabilite/cloture", label: "Clôture" },
      { href: "/comptabilite/ia", label: "IA comptable" },
    ],
  },
];

function correspond(pathname: string, href: string, exact?: boolean): boolean {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

/** Centre actif : celui dont un sous-onglet (ou l'adresse) correspond le mieux à la page. */
export function centreActif(pathname: string, centres: Centre[] = CENTRES): Centre | null {
  let meilleur: { c: Centre; n: number } | null = null;
  for (const c of centres) {
    for (const h of [{ href: c.href, exact: c.exact }, ...c.sous]) {
      if (correspond(pathname, h.href, h.exact) && (!meilleur || h.href.length > meilleur.n)) meilleur = { c, n: h.href.length };
    }
  }
  return meilleur?.c ?? null;
}

/** Sous-onglet actif : la correspondance la plus longue. */
export function sousActif(pathname: string, c: Centre): SousOnglet | null {
  let m: SousOnglet | null = null;
  for (const s of c.sous) if (correspond(pathname, s.href, s.exact) && (!m || s.href.length > m.href.length)) m = s;
  return m;
}

export interface EntreeNouveau {
  href: string;
  label: string;
  banque?: boolean;
}

/** Menu « + Nouveau » (comme QuickBooks), en trois colonnes. */
export const MENU_NOUVEAU: { titre: string; entrees: EntreeNouveau[] }[] = [
  {
    titre: "Clients",
    entrees: [
      { href: "/comptabilite/factures/nouvelle", label: "Facture" },
      { href: "/comptabilite/factures?statut=ouvertes", label: "Recevoir un paiement" },
    ],
  },
  {
    titre: "Fournisseurs",
    entrees: [
      { href: "/comptabilite/depenses/nouvelle", label: "Dépense" },
      { href: "/scanner", label: "Scanner un reçu" },
      { href: "/comptabilite/fournisseurs/nouvelle", label: "Facture fournisseur" },
      { href: "/comptabilite/fournisseurs?statut=ouvertes", label: "Payer une facture" },
      { href: "/comptabilite/recurrents", label: "Dépense récurrente" },
    ],
  },
  {
    titre: "Autres",
    entrees: [
      { href: "/comptabilite/banque/payer", label: "Virement ou paiement", banque: true },
      { href: "/comptabilite/banque/classer", label: "Classer la banque", banque: true },
      { href: "/comptabilite/journal/nouvelle", label: "Écriture de journal" },
      { href: "/comptabilite/journal/nouvelle?op=remise", label: "Remise TPS/TVQ" },
      { href: "/comptabilite/journal/nouvelle?op=transfert", label: "Transfert entre comptes" },
      { href: "/comptabilite/journal/nouvelle?op=carte", label: "Paiement de carte" },
      { href: "/comptabilite/cloture", label: "Clôturer une période" },
    ],
  },
];
