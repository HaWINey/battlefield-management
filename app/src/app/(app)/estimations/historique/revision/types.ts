/** Données (sérialisables) de l'écran de révision d'un document — module neutre, importé par la page et le client. */
import type { Alerte } from "@/lib/historique/controles";

export interface LigneUI {
  id: string;
  description: string;
  quantite: number | null;
  unite: string | null;
  uniteNormalisee: string | null;
  prixUnitaire: number | null;
  montant: number | null;
  nature: string;
  categorie: string | null;
  groupe: string | null;
  heures: number | null;
  taux: number | null;
  confiance: number | null;
  /** Champs changés par rapport à la valeur extraite, et cette valeur (info-bulle « extrait : … »). */
  corriges: string[];
  origine: Record<string, unknown> | null;
}

export interface PieceUI {
  id: string;
  typeDocument: string;
  source: string;
  statut: string;
  date: string | null;
  numero: string | null;
  ville: string | null;
  region: string | null;
  typeSoumission: string | null;
  categorie: string | null;
  sousTotal: number | null;
  tps: number | null;
  tvq: number | null;
  total: number | null;
  acompte: number | null;
  issue: string;
  fournisseur: string | null;
  groupe: string | null;
  alertes: Alerte[];
  validePar: string | null;
  valideLe: string | null;
  corrigeLe: string | null;
  lignes: LigneUI[];
}

export interface ObservationUI {
  id: string;
  tache: string;
  quantite: number | null;
  unite: string | null;
  heuresPersonne: number | null;
  date: string | null;
}

export interface DocumentUI {
  id: string;
  nom: string;
  chemin: string | null;
  statut: string;
  typeDetecte: string;
  confiance: number | null;
  nbAlertes: number;
  aRevoir: boolean;
  noteRevision: string | null;
  versionDeId: string | null;
  version: string;
  revuPar: string | null;
  revuLe: string | null;
  modele: string | null;
  lot: { id: string; nom: string };
  apercu: "pdf" | "image" | "office" | "aucun";
  pieces: PieceUI[];
  observations: ObservationUI[];
  /** Quasi-doublons (versions possibles de la même soumission). */
  versions: { id: string; nom: string; date: string | null; total: number | null; versionDeId: string | null }[];
}

export interface NavigationUI {
  precedent: string | null;
  suivant: string | null;
  position: number | null;
  total: number;
  /** Chaîne de requête des filtres de la file (« ?etat=… »), gardée d'un document à l'autre. */
  requete: string;
}
