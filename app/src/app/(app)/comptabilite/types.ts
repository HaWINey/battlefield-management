export interface CompteOpt {
  id: string;
  numero: string;
  nom: string;
  type: string;
  sousType: string | null;
}

export interface AcctOptions {
  clients: { id: string; name: string; city?: string | null; address?: string | null }[];
  projects: { id: string; name: string }[];
  vendors: { id: string; nom: string }[];
  vehicules: { id: string; nom: string; odometre: number | null }[];
  taxCodes: { id: string; code: string; nom: string; tauxTps: number; tauxTvq: number }[];
  comptesProduits: CompteOpt[];
  comptesCharges: CompteOpt[];
  comptesBanque: CompteOpt[];
}

export interface LigneState {
  description: string;
  quantite: number;
  prixUnitaire: number;
  compteId: string;
  taxCodeId: string;
  projectId: string;
}

export const ligneVide: LigneState = { description: "", quantite: 1, prixUnitaire: 0, compteId: "", taxCodeId: "", projectId: "" };
