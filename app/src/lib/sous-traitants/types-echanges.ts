/** Données de la fenêtre « Échanges & prix » (types partagés client/serveur, hors fichier « use server »). */
export interface PieceVue { nom: string; fichier: string; mime: string; taille: number }
export interface MessageVue { id: string; sens: string; sujet: string | null; corps: string; providerId: string | null; createdAt: string; pieces: PieceVue[] }
export interface PrixVue {
  id: string; cle: string | null; libelle: string; unite: string;
  prix: number | null; prixMin: number | null; prixMax: number | null;
  note: string | null; source: string; statut: string; prefere: boolean; createdAt: string;
}
export interface EchangesSt { messages: MessageVue[]; prix: PrixVue[]; relances: number; iaCoupee: boolean; gamme: string | null; descriptionService: string | null }
