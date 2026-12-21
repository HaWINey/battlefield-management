/**
 * Réglages du module Camions et santé-sécurité (2026-12-11), PAR ORGANISATION (lib/reglages.ts, valeurs JSON).
 * Rien de propre à Exemple dans le code : les valeurs ci-dessous sont des DÉPARTS, modifiables par l'administrateur.
 * Les contacts d'urgence n'ont AUCUNE valeur de départ : l'administrateur les saisit.
 */
import { reglagesDe } from "@/lib/reglages";

export interface ElementGabarit { cle: string; libelle: string }
export interface PointInspection extends ElementGabarit { mensuel?: boolean }
/** Intervalle d'entretien : tous les `km`, toutes les `heures` moteur (machines, L9-04), tous les `mois`, ou une date annuelle limite `avant` (MM-JJ). */
export interface Intervalle { libelle: string; type: string; km?: number; heures?: number; mois?: number; avant?: string }
export interface ContactUrgence { nom: string; telephone: string }
export interface Etape { titre: string; texte: string }

export interface ReglagesFlotte {
  gabaritEquipement: ElementGabarit[];
  gabaritInspection: PointInspection[];
  intervalles: Record<string, Intervalle>;
  /** Rappel de la vérification hebdomadaire : jour (1 = lundi … 7 = dimanche) et heure (0-23), America/Toronto. */
  rappelInspection: { jour: number; heure: number };
  contactsUrgence: ContactUrgence[];
  marcheRoute: Etape[];
  marcheTravail: Etape[];
  /** Seuil des « dommages matériels importants » de la CNESST (indexé chaque année) : à saisir, jamais codé en dur. */
  seuilDommagesCnesst: number | null;
  /** Liste de suivi CNESST par événement (textes modifiables). */
  suiviCnesst: ElementGabarit[];
  liensCnesst: { libelle: string; url: string }[];
}

const k = (libelle: string) => ({ cle: libelle.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), libelle });

export const DEPART: ReglagesFlotte = {
  gabaritEquipement: [
    "Protège-cabine", "Doublure de boîte", "Boule triple (1 7/8, 2, 2 5/16 po)", "Miroirs de remorquage", "Contrôleur de freins",
    "Prise 7 broches", "Sangles", "Coffre", "Pneus d'hiver", "Garde-boue", "Traceur", "Trousse de premiers secours", "Extincteur",
    "Triangles", "Câbles de survoltage", "Pneu de secours", "Bac de liquides (huile, refroidissement, lave-glace, freins)", "Lettrage",
  ].map(k),
  gabaritInspection: [
    k("Huile"), k("Liquide de refroidissement"), k("Lave-glace"), k("Pneus"), { ...k("Pneu de secours"), mensuel: true },
    k("Feux et prise de remorque"), k("Témoins au tableau de bord"), k("Documents, trousse, extincteur et bac de liquides"),
  ],
  intervalles: {
    huile: { libelle: "Changement d'huile", type: "HUILE", km: 8000 },
    antirouille: { libelle: "Antirouille", type: "ANTIROUILLE", avant: "11-15" },
    pneus_hiver: { libelle: "Pneus d'hiver posés", type: "PNEUS", avant: "12-01" },
    rappels_constructeur: { libelle: "Vérifier les rappels du constructeur", type: "AUTRE", mois: 12 },
    pile_traceur: { libelle: "Pile du traceur", type: "AUTRE", mois: 12 },
  },
  rappelInspection: { jour: 1, heure: 7 },
  contactsUrgence: [],
  marcheRoute: [
    { titre: "Sécurise les lieux", texte: "Feux de détresse, triangles. Personne ne reste sur la chaussée." },
    { titre: "Blessés ?", texte: "Appelle le 911 tout de suite s'il y a un blessé, du feu ou une fuite." },
    { titre: "Appelle le bureau", texte: "Un des contacts d'urgence ci-dessus." },
    { titre: "Note et photographie", texte: "Plaques, permis, assurances de l'autre conducteur, dommages, lieux, témoins. Remplis le constat amiable si possible." },
    { titre: "Remplis le rapport", texte: "Bouton « Rapport d'accident de véhicule » : tu peux le finir plus tard." },
  ],
  marcheTravail: [
    { titre: "Premiers soins", texte: "Sécurise la personne et donne les premiers secours. 911 si c'est grave." },
    { titre: "Appelle le bureau", texte: "Un des contacts d'urgence ci-dessus." },
    { titre: "Accident grave ?", texte: "Ne touche pas aux lieux avant l'arrivée de l'inspecteur, sauf pour éviter une aggravation." },
    { titre: "Inscris l'événement", texte: "Bouton « Registre » : même un petit incident ou un premier soin." },
  ],
  seuilDommagesCnesst: null,
  suiviCnesst: [
    k("Attestation médicale reçue"), k("Avis de l'employeur et demande de remboursement (ADR) transmis"),
    k("Copie de la Réclamation du travailleur reçue"), k("Salaire du jour de l'accident payé à 100 %"),
    k("90 % du salaire net versé pour les 14 premiers jours d'absence"),
  ],
  liensCnesst: [
    { libelle: "CNESST : déclarer un accident du travail (employeur)", url: "https://www.cnesst.gouv.qc.ca/" },
    { libelle: "CNESST : formulaires", url: "https://www.cnesst.gouv.qc.ca/fr/formulaires" },
  ],
};

export const CLE_REGLAGES_FLOTTE = "flotte.reglages";

export async function lireReglagesFlotte(orgId: string): Promise<ReglagesFlotte> {
  const brut = await reglagesDe(orgId).lire(CLE_REGLAGES_FLOTTE);
  if (!brut) return DEPART;
  try {
    return { ...DEPART, ...(JSON.parse(brut) as Partial<ReglagesFlotte>) };
  } catch {
    return DEPART;
  }
}

export async function ecrireReglagesFlotte(orgId: string, partiel: Partial<ReglagesFlotte>): Promise<ReglagesFlotte> {
  const actuels = await lireReglagesFlotte(orgId);
  const neufs = { ...actuels, ...partiel };
  await reglagesDe(orgId).ecrire(CLE_REGLAGES_FLOTTE, JSON.stringify(neufs));
  return neufs;
}
