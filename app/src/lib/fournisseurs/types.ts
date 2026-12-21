/** Types de fournisseurs de matériaux (Vendor.typeFournisseur) — L'admin, 2026-11-08. Code PUR. */
export const TYPES_FOURNISSEUR = [
  { cle: "QUINCAILLERIE", libelle: "Quincaillerie / centre de rénovation" },
  { cle: "BOIS", libelle: "Bois et matériaux de construction" },
  { cle: "PAVE_AGREGATS", libelle: "Pavé, blocs et agrégats (carrière, sablière)" },
  { cle: "BETON", libelle: "Béton et ciment" },
  { cle: "CERAMIQUE_PLANCHER", libelle: "Céramique et couvre-plancher" },
  { cle: "PLOMBERIE", libelle: "Plomberie (distributeur)" },
  { cle: "ELECTRICITE", libelle: "Électricité (distributeur)" },
  { cle: "PEINTURE", libelle: "Peinture" },
  { cle: "ARMOIRES_COMPTOIRS", libelle: "Armoires et comptoirs" },
  { cle: "PORTES_FENETRES", libelle: "Portes et fenêtres" },
  { cle: "LOCATION", libelle: "Location d'équipement" },
  { cle: "AUTRE", libelle: "Autre" },
] as const;

export type TypeFournisseur = (typeof TYPES_FOURNISSEUR)[number]["cle"];

export const libelleTypeFournisseur = (cle: string | null | undefined): string =>
  TYPES_FOURNISSEUR.find((t) => t.cle === cle)?.libelle ?? "Fournisseur";
