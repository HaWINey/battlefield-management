/**
 * Signaux de permis retenus pour Exemple — module NEUTRE (aucune dépendance Node), partagé par
 * l'import serveur (permis-quebec.ts) et l'interface (permis-table.tsx).
 */
export interface SignalPermis {
  cle: string;
  libelle: string;
  /** Ce que Exemple peut offrir à cette adresse. */
  services: string;
  /** Pertinence pour Exemple (0-100) : sert au tri. */
  score: number;
  motif: RegExp;
}

/** Raisons de permis retenues (ordre = priorité si plusieurs motifs correspondent). */
export const SIGNAUX_PERMIS: SignalPermis[] = [
  { cle: "piscine-creusee", libelle: "Piscine creusée", services: "Aménagement autour de la piscine : pavé, dalles, muret, terrassement", score: 90, motif: /piscine creus[ée]e|semi-creus/i },
  { cle: "maison-neuve", libelle: "Maison neuve (1 à 3 logements)", services: "Entrée de pavé, terrassement, tourbe, aménagement paysager", score: 85, motif: /nouveau b[âa]timent d'habitation de 1 [àa] 3/i },
  { cle: "garage", libelle: "Garage / abri d'auto", services: "Nouvelle entrée ou élargissement en pavé", score: 80, motif: /garage attach[ée]|abri d'automobile|abri d'auto en garage/i },
  { cle: "agrandissement", libelle: "Agrandissement résidentiel", services: "Remise en état du terrain, pavé, aménagement ; finition intérieure", score: 75, motif: /agrandissement d'un b[âa]timent r[ée]sidentiel de 1 [àa] 3|r[ée]novation ext[ée]rieure, agrandissement ou exhaussement/i },
  { cle: "galerie", libelle: "Galerie, perron, escalier", services: "Marches, perron et palier en pavé, aménagement de l'entrée", score: 70, motif: /galerie, perron, balcon, terrasse, escalier/i },
  { cle: "mur-soutenement", libelle: "Mur de soutènement / remblai", services: "Muret, terrassement, drainage", score: 70, motif: /mur de sout[èe]nement|remblai|d[ée]blai|r[ée]tention des eaux/i },
  { cle: "amenagement", libelle: "Aménagement paysager", services: "Aménagement paysager, pavé", score: 65, motif: /am[ée]nagement\s+paysager/i },
  { cle: "logements", libelle: "Ajout de logements", services: "Rénovation intérieure (cuisine, salle de bain), entrée", score: 55, motif: /ajout d'un ou plusieurs logements/i },
  { cle: "batiment-accessoire", libelle: "Garage détaché / remise", services: "Accès en pavé, dalle, terrassement autour", score: 50, motif: /b[âa]timent d[ée]tach[ée] de plus de 18 m.{1,3} accessoire [àa] une habitation|maison de jardin/i },
  { cle: "demolition", libelle: "Démolition (reconstruction à venir)", services: "Excavation, terrassement, futur aménagement", score: 45, motif: /d[ée]molition d'un b[âa]timent principal/i },
  { cle: "piscine-hors-terre", libelle: "Piscine hors terre", services: "Patio ou dalles autour de la piscine", score: 40, motif: /piscine hors terre/i },
];

export function signalDuPermis(raison: string): SignalPermis | null {
  return SIGNAUX_PERMIS.find((s) => s.motif.test(raison)) ?? null;
}
export const signalParCle = (cle: string) => SIGNAUX_PERMIS.find((s) => s.cle === cle) ?? null;
