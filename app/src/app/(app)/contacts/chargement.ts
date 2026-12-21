/**
 * L10-05 — Section Clients : ne lire que la liste de l'onglet affiché (?tab=…). Module PUR (testé seul,
 * chargement.test.ts) ; les tuiles et les compteurs des onglets viennent de count() quand la liste n'est pas lue.
 *
 * Les filtres des compteurs sont ceux du calcul en mémoire (même définition des deux côtés) :
 *   - leads actifs = non archivés, étape « en vente » (hors ETAPES_SANS_PROCHAIN_PAS, L2A-11) ;
 *   - nouveaux (7 jours) = non archivés, créés depuis moins de 7 jours (toutes étapes) ;
 *   - devis en attente = statut ENVOYE.
 */
import type { LeadStage, Prisma } from "@prisma/client";
import { ETAPES_SANS_PROCHAIN_PAS } from "@/lib/leads/prochain-pas";
import type { Onglet } from "./onglets";

export interface ListesACharger {
  leads: boolean;
  clients: boolean;
  devis: boolean;
  estimations: boolean;
}

/** Une seule liste lue par visite : celle de l'onglet affiché. */
export function listesACharger(onglet: Onglet): ListesACharger {
  return { leads: onglet === "leads", clients: onglet === "clients", devis: onglet === "devis", estimations: onglet === "estimations" };
}

const SEPT_JOURS_MS = 7 * 24 * 3600 * 1000;

export function ilYaSeptJours(maintenant: Date): Date {
  return new Date(maintenant.getTime() - SEPT_JOURS_MS);
}

/** Filtre count() des leads actifs (même définition que comptesLeads). */
export function whereLeadsActifs(): Prisma.LeadWhereInput {
  return { archivedAt: null, stage: { notIn: ETAPES_SANS_PROCHAIN_PAS } };
}

/** Filtre count() des nouveaux leads des 7 derniers jours (même définition que comptesLeads). */
export function whereLeadsNouveaux(maintenant: Date): Prisma.LeadWhereInput {
  return { archivedAt: null, createdAt: { gt: ilYaSeptJours(maintenant) } };
}

/** Compteurs calculés sur la liste déjà lue (leads non archivés). */
export function comptesLeads(leads: { stage: LeadStage; createdAt: Date }[], maintenant: Date): { actifs: number; nouveaux7j: number } {
  const depuis = ilYaSeptJours(maintenant);
  return {
    actifs: leads.filter((l) => !ETAPES_SANS_PROCHAIN_PAS.includes(l.stage)).length,
    nouveaux7j: leads.filter((l) => l.createdAt > depuis).length,
  };
}
