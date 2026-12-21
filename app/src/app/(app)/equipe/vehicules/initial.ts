/**
 * Valeurs initiales du formulaire véhicule (module NEUTRE, importable par les Server Components).
 * Toutes les pages qui ouvrent VehicleForm en modification passent par `versInitial` : le formulaire renvoie TOUS les
 * champs de la fiche, un champ oublié ici serait effacé à l'enregistrement.
 */
import type { Vehicle, Role } from "@prisma/client";
import { toDateInputValue } from "@/lib/utils";
import { voitTraceur } from "@/lib/flotte/acces";

export interface VehicleInitial {
  id: string;
  nom: string;
  type: Vehicle["type"];
  statut: Vehicle["statut"];
  plaque: string | null;
  annee: number | null;
  marque: string | null;
  modele: string | null;
  vin: string | null;
  odometre: number | null;
  prixAchat: number | null;
  dateAchat: string | null; // YYYY-MM-DD
  vendorId: string | null;
  notes: string | null;
  hasFixedAsset: boolean;
  numeroUnite: string | null;
  moteur: string | null;
  transmission: string | null;
  rouage: string | null;
  rapportPont: string | null;
  capaciteRemorquageLb: number | null;
  chargeUtileLb: number | null;
  poidsBouleMaxLb: number | null;
  pneusDimension: string | null;
  pneusPressionPsi: number | null;
  coupleEcrousLbPi: number | null;
  huileType: string | null;
  huileQuantiteL: number | null;
  filtreHuile: string | null;
  liquideRefroidissement: string | null;
  liquideFreins: string | null;
  hauteurHorsToutMm: number | null;
  assureur: string | null;
  numeroPolice: string | null;
  ligneReclamation: string | null;
  garageNom: string | null;
  garageTelephone: string | null;
  /** Absent (undefined) pour un rôle qui ne voit pas le traceur. */
  emplacementTraceur?: string | null;
  conducteurHabituelId: string | null;
}

export function versInitial(v: Vehicle, role: Role): VehicleInitial {
  return {
    id: v.id,
    nom: v.nom,
    type: v.type,
    statut: v.statut,
    plaque: v.plaque,
    annee: v.annee,
    marque: v.marque,
    modele: v.modele,
    vin: v.vin,
    odometre: v.odometre,
    prixAchat: v.prixAchat != null ? Number(v.prixAchat) : null,
    dateAchat: toDateInputValue(v.dateAchat) || null,
    vendorId: v.vendorId,
    notes: v.notes,
    hasFixedAsset: !!v.fixedAssetId,
    numeroUnite: v.numeroUnite,
    moteur: v.moteur,
    transmission: v.transmission,
    rouage: v.rouage,
    rapportPont: v.rapportPont,
    capaciteRemorquageLb: v.capaciteRemorquageLb,
    chargeUtileLb: v.chargeUtileLb,
    poidsBouleMaxLb: v.poidsBouleMaxLb,
    pneusDimension: v.pneusDimension,
    pneusPressionPsi: v.pneusPressionPsi,
    coupleEcrousLbPi: v.coupleEcrousLbPi,
    huileType: v.huileType,
    huileQuantiteL: v.huileQuantiteL != null ? Number(v.huileQuantiteL) : null,
    filtreHuile: v.filtreHuile,
    liquideRefroidissement: v.liquideRefroidissement,
    liquideFreins: v.liquideFreins,
    hauteurHorsToutMm: v.hauteurHorsToutMm,
    assureur: v.assureur,
    numeroPolice: v.numeroPolice,
    ligneReclamation: v.ligneReclamation,
    garageNom: v.garageNom,
    garageTelephone: v.garageTelephone,
    ...(voitTraceur(role) ? { emplacementTraceur: v.emplacementTraceur } : {}),
    conducteurHabituelId: v.conducteurHabituelId,
  };
}
