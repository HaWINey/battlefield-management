/**
 * État local des cartes du tableau des leads (L2A-04), code PUR : un déplacement change UNE carte, et une erreur du
 * serveur ne remet que la carte fautive à sa place d'avant (les autres cartes déjà déplacées ne reviennent pas).
 */
import type { LeadStage } from "@prisma/client";
import type { EtatEtape } from "@/lib/tableau-bord/regles";

export interface CarteEtat {
  id: string;
  stage: LeadStage;
  etape?: (EtatEtape & { estime: boolean }) | null;
  rdvAVenir?: boolean;
}

/** Ce qu'il faut pour remettre une carte à sa place si le serveur refuse. */
export type AvantDepot = Pick<CarteEtat, "stage" | "etape" | "rdvAVenir">;

export function avantDepot<T extends CarteEtat>(leads: T[], id: string): AvantDepot | null {
  const l = leads.find((x) => x.id === id);
  return l ? { stage: l.stage, etape: l.etape, rdvAVenir: l.rdvAVenir } : null;
}

/** Carte posée dans une nouvelle colonne : le compteur de temps repart à zéro (la page rechargée donnera l'état exact). */
export function deplacerCarte<T extends CarteEtat>(leads: T[], id: string, stage: LeadStage): T[] {
  return leads.map((l) => (l.id === id ? { ...l, stage, etape: l.etape ? { jours: 0, niveau: "ok" as const, raison: null, urgence: 0, estime: false } : l.etape } : l));
}

/** Refus du serveur : SEULEMENT cette carte revient à son état d'avant. */
export function remettreCarte<T extends CarteEtat>(leads: T[], id: string, avant: AvantDepot | null): T[] {
  if (!avant) return leads;
  return leads.map((l) => (l.id === id ? { ...l, stage: avant.stage, etape: avant.etape, rdvAVenir: avant.rdvAVenir } : l));
}

/** « RDV booké » réussi : la carte a désormais un RDV à venir (un 2e dépôt ne redemande pas la date). */
export function marquerRdvAVenir<T extends CarteEtat>(leads: T[], id: string): T[] {
  return leads.map((l) => (l.id === id ? { ...l, rdvAVenir: true } : l));
}
