/**
 * Plan de maison — étages et validation des poses (plan mesures-reekon, § 8). PUR.
 * Les étages sont gardés en JSON dans PlanMaison.etages : [{ id, nom, ordre }].
 */

import type { PlacementPiece } from "./assemblage";
import { normeDeg } from "./commun";

export interface EtageMaison {
  /** Identifiant court, stable (« e1 », « e2 »…). */
  id: string;
  nom: string;
  ordre: number;
}

export const ETAGES_MAX = 8;
export const NOM_MAX = 60;
export const ETAGE_PAR_DEFAUT: EtageMaison = { id: "e1", nom: "Rez-de-chaussée", ordre: 0 };
/** Noms proposés pour un nouvel étage, dans l'ordre. */
export const NOMS_ETAGES = ["Rez-de-chaussée", "Étage", "Sous-sol", "2e étage", "Combles", "Mezzanine"];

const ID_ETAGE = /^e\d{1,4}$/;
/** Coordonnée permise sur un plan (± 1 km, en mm). */
export const COORD_MAX_MM = 1_000_000;

/** Lecture tolérante du JSON en base : étages valides, triés, au moins un. */
export function lireEtages(json: unknown): EtageMaison[] {
  const brut = Array.isArray(json) ? json : [];
  const vus = new Set<string>();
  const res: EtageMaison[] = [];
  for (const x of brut) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : "";
    const nom = typeof o.nom === "string" ? o.nom.trim().slice(0, NOM_MAX) : "";
    if (!ID_ETAGE.test(id) || vus.has(id) || !nom) continue;
    vus.add(id);
    res.push({ id, nom, ordre: typeof o.ordre === "number" && Number.isFinite(o.ordre) ? o.ordre : res.length });
  }
  res.sort((a, b) => a.ordre - b.ordre);
  const tries = res.map((e, i) => ({ ...e, ordre: i }));
  return tries.length ? tries : [ETAGE_PAR_DEFAUT];
}

/** Nom propre (1 à 60 caractères) ou null. */
export function nomValide(nom: unknown, max = NOM_MAX): string | null {
  if (typeof nom !== "string") return null;
  const n = nom.replace(/\s+/g, " ").trim().slice(0, max);
  return n || null;
}

export function ajouterEtage(etages: EtageMaison[], nom?: string | null): { etages: EtageMaison[]; id: string } | { erreur: string } {
  if (etages.length >= ETAGES_MAX) return { erreur: `${ETAGES_MAX} étages au plus.` };
  const max = Math.max(0, ...etages.map((e) => Number(e.id.slice(1)) || 0));
  const id = `e${max + 1}`;
  const libre = NOMS_ETAGES.find((n) => !etages.some((e) => e.nom === n)) ?? `Étage ${etages.length + 1}`;
  const n = nomValide(nom) ?? libre;
  return { etages: [...etages, { id, nom: n, ordre: etages.length }], id };
}

export function renommerEtage(etages: EtageMaison[], id: string, nom: unknown): EtageMaison[] | { erreur: string } {
  const n = nomValide(nom);
  if (!n) return { erreur: "Nom d'étage invalide." };
  if (!etages.some((e) => e.id === id)) return { erreur: "Étage introuvable." };
  return etages.map((e) => (e.id === id ? { ...e, nom: n } : e));
}

/** Retire un étage VIDE (`nbPieces` = pièces posées dessus). Le dernier étage ne se retire pas. */
export function retirerEtage(etages: EtageMaison[], id: string, nbPieces: number): EtageMaison[] | { erreur: string } {
  if (!etages.some((e) => e.id === id)) return { erreur: "Étage introuvable." };
  if (etages.length <= 1) return { erreur: "Un plan garde au moins un étage." };
  if (nbPieces > 0) return { erreur: "Retirez ou déplacez d'abord les pièces de cet étage." };
  return etages.filter((e) => e.id !== id).map((e, i) => ({ ...e, ordre: i }));
}

export function deplacerEtage(etages: EtageMaison[], id: string, sens: -1 | 1): EtageMaison[] | { erreur: string } {
  const i = etages.findIndex((e) => e.id === id);
  if (i < 0) return { erreur: "Étage introuvable." };
  const j = i + sens;
  if (j < 0 || j >= etages.length) return etages;
  const copie = [...etages];
  [copie[i], copie[j]] = [copie[j], copie[i]];
  return copie.map((e, k) => ({ ...e, ordre: k }));
}

/** Pose reçue du navigateur ou du connecteur → pose valide (mm entiers, rotation 0–360°), sinon null. */
export function lirePlacement(p: unknown): PlacementPiece | null {
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  const x = typeof o.xMm === "number" ? o.xMm : Number.NaN;
  const y = typeof o.yMm === "number" ? o.yMm : Number.NaN;
  const r = o.rotationDeg === undefined ? 0 : typeof o.rotationDeg === "number" ? o.rotationDeg : Number.NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r)) return null;
  if (Math.abs(x) > COORD_MAX_MM || Math.abs(y) > COORD_MAX_MM) return null;
  if (o.miroir !== undefined && typeof o.miroir !== "boolean") return null;
  return { xMm: Math.round(x) || 0, yMm: Math.round(y) || 0, rotationDeg: Math.round(normeDeg(r) * 100) / 100 % 360, miroir: o.miroir === true };
}

/** Nord : null ou un angle 0–360°. `undefined` = valeur refusée. */
export function lireNord(v: unknown): number | null | undefined {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  return Math.round(normeDeg(v) * 10) / 10 % 360;
}
