/**
 * Vérifications intelligentes d'un relevé (plan mesures-reekon § 7, lot F) — types et outils COMMUNS.
 * Module PUR : ni React ni Prisma, importable côté client et serveur.
 *
 * Un « constat » = une chose vérifiée sur la fiche, avec sa gravité, une phrase claire, la cible à montrer sur le
 * plan (« mur:<ref> », « element:<ref> » ou « piece », même convention que lib/fiches/validation.ts) et, au besoin,
 * des LIGNES PROPOSÉES pour l'estimation. Ces lignes sont des quantités SANS PRIX : l'estimateur les reprend ou non.
 *
 * Tous les repères chiffrés de ce dossier sont des REPÈRES USUELS du métier (guides de conception, fiches de
 * fabricants), à valider : aucun n'est présenté comme une exigence du Code.
 */

import { mmEnTexte } from "../unites";

export type Gravite = "ok" | "surveiller" | "corriger";
export const LIBELLE_GRAVITE: Record<Gravite, string> = { ok: "Correct", surveiller: "À surveiller", corriger: "À corriger" };
/** Ordre de tri : le plus grave d'abord. */
export const RANG_GRAVITE: Record<Gravite, number> = { corriger: 0, surveiller: 1, ok: 2 };

export type Domaine = "geometrie" | "passage" | "degagements" | "cuisine" | "salle-de-bain";
export const LIBELLE_DOMAINE: Record<Domaine, string> = {
  geometrie: "Équerre, aplomb, niveau",
  passage: "Est-ce que ça rentre ?",
  degagements: "Dégagements",
  cuisine: "Cuisine",
  "salle-de-bain": "Salle de bain",
};

/** Ligne proposée pour l'estimation : une quantité et sa raison, JAMAIS de prix. */
export interface LigneProposee {
  /** Code stable (ex. « AUTONIVELANT_SAC ») : sert à regrouper et à faire le lien avec un assemblage. */
  code: string;
  libelle: string;
  quantite: number;
  unite: string;
  raison: string;
}

export interface Constat {
  /** Identifiant stable dans un rapport (ex. « equerre:<ref> »). */
  id: string;
  domaine: Domaine;
  gravite: Gravite;
  /** Titre court (une ligne). */
  titre: string;
  /** Phrase claire en français, lisible sur le chantier. */
  phrase: string;
  /** Précisions montrées quand on déplie le constat. */
  details: string[];
  /** Ce qu'il faut montrer sur le plan : « mur:<ref> », « element:<ref> », « piece » ; null = rien à montrer. */
  cible: string | null;
  /** Valeur principale (mm) : écart, marge, jeu… (négative = manque). */
  valeurMm?: number;
  lignes: LigneProposee[];
}

/** Mesure absente qui EMPÊCHE une vérification. */
export interface MesureManquante {
  id: string;
  domaine: Domaine;
  cible: string | null;
  /** Ex. « pas de hauteur d'allège : centrage de l'évier impossible ». */
  message: string;
}

export interface ResultatVerification {
  constats: Constat[];
  manquantes: MesureManquante[];
}

export const vide = (): ResultatVerification => ({ constats: [], manquantes: [] });

// ── Unités et textes ────────────────────────────────────────────────────────────────────────────────
export const MM_PAR_PO = 25.4;
export const MM_PAR_PI = 304.8;
export const po = (n: number): number => Math.round(n * MM_PAR_PO);
/** mm → « 1 1/4 po » (au 1/8 po). Valeur négative : le signe est retiré, au texte de dire « manque ». */
export const enPo = (mm: number): string => mmEnTexte(Math.abs(mm), "po");
/** mm → « 3 pi 4 1/2 po » pour une longueur ; sous 2 pi, en pouces seulement. */
export function enPiPo(mm: number): string {
  const a = Math.abs(mm);
  if (a < 2 * MM_PAR_PI) return enPo(a);
  const huitiemes = Math.round((a / MM_PAR_PO) * 8);
  const pieds = Math.floor(huitiemes / (12 * 8));
  const reste = huitiemes - pieds * 12 * 8;
  return reste === 0 ? `${pieds} pi` : `${pieds} pi ${mmEnTexte((reste / 8) * MM_PAR_PO, "po")}`;
}
/** Nombre à virgule (fr-CA). */
export const nombre = (x: number, decimales = 1): string =>
  new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 0, maximumFractionDigits: decimales }).format(x);

/** Gravité d'une valeur ABSOLUE selon deux seuils : ≤ ok → ok ; ≤ corriger → à surveiller ; au-delà → à corriger. */
export function graviteParSeuils(valeur: number, seuilOk: number, seuilCorriger: number): Gravite {
  const v = Math.abs(valeur);
  return v <= seuilOk ? "ok" : v <= seuilCorriger ? "surveiller" : "corriger";
}

/** Gravité d'un DÉGAGEMENT (plus c'est grand, mieux c'est) : ≥ repère → ok ; ≥ minimum → à surveiller ; sinon à corriger. */
export function graviteDegagement(mm: number, repere: number, minimum: number): Gravite {
  return mm >= repere ? "ok" : mm >= minimum ? "surveiller" : "corriger";
}

/** Fusionne les lignes de même code et même unité (quantités additionnées, raisons jointes). */
export function fusionnerLignes(lignes: LigneProposee[]): LigneProposee[] {
  const parCle = new Map<string, LigneProposee>();
  for (const l of lignes) {
    const cle = `${l.code}|${l.unite}`;
    const deja = parCle.get(cle);
    if (!deja) { parCle.set(cle, { ...l }); continue; }
    deja.quantite = Math.round((deja.quantite + l.quantite) * 100) / 100;
    if (!deja.raison.includes(l.raison)) deja.raison = `${deja.raison} ; ${l.raison}`;
  }
  return [...parCle.values()];
}
