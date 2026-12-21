/**
 * Catalogue Milmonde (extraction du spec book MM02 v2, plan Milmonde §3) : lecture du JSON livré avec le code. Module PUR.
 * Les plages viennent d'une extraction automatique : chaque ligne reste « non validée » tant que l'admin ne l'a pas revue
 * contre la page du spec book (FabricantModule.valide, écran Fournisseurs → Milmonde).
 */
import brut from "./catalogue.json";
import type { AccessoireCatalogue, EnteteFabricant, ModuleCatalogue, Plage } from "../types";

export const CLE_MILMONDE = "milmonde";

interface ModuleBrut { code: string; nom: string; categorie: string; pageSpecBook: number; largeur: number[] | null; hauteur: number[] | null; profondeur: number[] | null; description?: string }

const plage = (p: number[] | null): Plage => (p && p.length === 2 ? [p[0], p[1]] : null);

export function modulesMilmonde(): (ModuleCatalogue & { notes: string[] })[] {
  return (brut.modules as ModuleBrut[]).map((m) => ({
    code: m.code, nom: m.nom, categorie: m.categorie, pageSpecBook: m.pageSpecBook,
    largeur: plage(m.largeur), hauteur: plage(m.hauteur), profondeur: plage(m.profondeur),
    valide: false, notes: m.description ? [m.description] : [],
  }));
}

/** Famille d'un accessoire selon son code. */
export function familleAccessoire(code: string): string {
  if (/PAN$|^BA$|^BB$|^BC$|^LP$/.test(code)) return "panneau";
  if (/^CF|^F$|^OF$|^PF$/.test(code)) return "filler";
  if (/^LB/.test(code)) return "cache-lumiere";
  if (/^VD/.test(code)) return "cantonniere";
  if (/^WMS/.test(code)) return "tablette";
  return "autre";
}

export function accessoiresMilmonde(): AccessoireCatalogue[] {
  return brut.accessoires.map((a) => ({ code: a.code, nom: a.nom, famille: familleAccessoire(a.code), pageSpecBook: a.page }));
}

/** Référentiel (options d'en-tête, moulures, portes, coordonnées) gardé tel quel sur la fiche du fabricant. */
export function referentielMilmonde() {
  return { contact: brut.contact, entete: brut.entete, moulures: brut.moulures, portes: brut.portes, source: brut.source };
}

/**
 * En-tête par défaut de Exemple (plan §9 question 2 : à confirmer par l'admin) : mélamine blanche, AvanTech YOU anthracite,
 * Sensys 110° fermeture en douceur, grain vertical, tiroirs slab.
 */
export const ENTETE_DEFAUT_MILMONDE: Partial<EnteteFabricant> = {
  construction: "Mélamine blanche MB (uni 555)",
  coulisses: "AvanTech YOU anthracite (std)",
  pentures: "Sensys 110° (fermeture en douceur)",
  grain: "Vertical (std)",
  facadeTiroir: "Uni (slab)",
};

export const COURRIEL_SOUMISSION_MILMONDE = brut.contact.courrielSoumission;
export const GABARIT_MILMONDE = "templates/fabricants/milmonde/page-presentation-fr.xlsx";
