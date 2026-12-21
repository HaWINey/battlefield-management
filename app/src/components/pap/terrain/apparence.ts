/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §5, T2.2, T2.3, T2.4, T5.1b) — fonctions PURES de l'appli vendeur :
 * couleur et pictogramme d'une épingle (par statut, par valeur, par année), affichage optimiste d'un statut posé
 * hors ligne, construction d'une entrée de cognage (porte existante, adresse du RQA, porte ajoutée à la main), compteurs.
 * Règle d'affichage (§5) : porte sans lead = couleur du statut, porte avec lead = couleur du type ; pictogramme toujours.
 */
import type { EntreeCognage } from "@/lib/pap/cognage";
import { couleurTentatives } from "@/lib/pap/carte/couleurs";
import { pictoStatut } from "./textes";

/** Ce que l'appli lit dans PointCarte.donnees (DonneesPorte, lib/pap/portes.ts). */
export interface DonneesEpingle {
  porteId?: string | null;
  adresseRefId?: string | null;
  adresse?: string;
  statutCode?: string | null;
  statutType?: string | null;
  couleur?: string | null;
  tentatives?: number;
  derniereVisite?: string | null;
  bloquee?: boolean;
  categorie?: { couleur: string } | null;
  valeur?: number | null;
  valeurTerrain?: number | null;
  anneeConstruction?: number | null;
  /** Porte ajoutée à la main sur le téléphone, pas encore envoyée. */
  nouvelle?: boolean;
}

export interface StatutVue { code: string; libelle: string; couleur: string; icone: string | null; type: string; grosBouton: boolean; ordre: number }

/** Statut posé sur le téléphone, affiché tout de suite (avant l'accusé et le rafraîchissement). */
export interface Surcouche { statutCode: string; couleur: string; tentatives: number; at: number }

export type CouleurPar = "statut" | "valeur" | "annee";

export const NEUTRE = "#ffffff";
export const BLOQUEE = "#d1d5db";

/** Types où quelqu'un a répondu (même liste que lib/pap/statuts.ts TYPES_CONTACT). */
export const TYPES_CONTACT = ["REFUS", "RAPPEL", "LEAD", "RDV", "VENDU", "NON_ADMISSIBLE"];
/** Statuts posés par le CRM, jamais par le vendeur. */
export const TYPES_AUTOMATIQUES = ["VENDU", "CLIENT"];

/** Statuts de repli (lib/pap/statuts.ts STATUTS_DEPART), si la journée n'est pas encore téléchargée. */
export const STATUTS_REPLI: StatutVue[] = [
  { code: "PAS_LA", libelle: "Pas là", couleur: "#9ca3af", icone: "door-closed", type: "TENTATIVE", grosBouton: true, ordre: 10 },
  { code: "PAS_LA_ACCROCHE", libelle: "Pas là + accroche-porte", couleur: "#6b7280", icone: "mail", type: "ACCROCHE", grosBouton: false, ordre: 20 },
  { code: "PAS_INTERESSE", libelle: "Pas intéressé", couleur: "#dc2626", icone: "x-circle", type: "REFUS", grosBouton: true, ordre: 30 },
  { code: "REVENIR", libelle: "Revenir", couleur: "#f97316", icone: "calendar-clock", type: "RAPPEL", grosBouton: true, ordre: 40 },
  { code: "INTERESSE", libelle: "Intéressé", couleur: "#16a34a", icone: "thumbs-up", type: "LEAD", grosBouton: false, ordre: 50 },
  { code: "RDV_PRIS", libelle: "RDV pris", couleur: "#15803d", icone: "calendar-check", type: "RDV", grosBouton: false, ordre: 60 },
  { code: "NE_PAS_COGNER", libelle: "Ne pas cogner", couleur: "#111827", icone: "ban", type: "BLOCAGE", grosBouton: false, ordre: 80 },
  { code: "AFFICHE", libelle: "Affiche « pas de sollicitation »", couleur: "#1f2937", icone: "sign", type: "AFFICHE", grosBouton: false, ordre: 90 },
  { code: "NON_ADMISSIBLE", libelle: "Non admissible", couleur: "#c4b5fd", icone: "circle-slash", type: "NON_ADMISSIBLE", grosBouton: false, ordre: 100 },
];

/** Statuts que le vendeur peut poser, triés : les 3 gros boutons, puis les autres. */
export function statutsVendeur(statuts: StatutVue[] | null | undefined): { gros: StatutVue[]; autres: StatutVue[] } {
  const liste = (statuts?.length ? statuts : STATUTS_REPLI).filter((s) => !TYPES_AUTOMATIQUES.includes(s.type)).sort((a, b) => a.ordre - b.ordre);
  return { gros: liste.filter((s) => s.grosBouton).slice(0, 3), autres: liste.filter((s) => !s.grosBouton) };
}

/** Clé d'une porte pour la surcouche : l'adresse du RQA reste la même quand « ref:… » devient l'id de la Porte. */
export const clePorte = (id: string, d: DonneesEpingle | undefined) => (d?.adresseRefId ? `ref:${d.adresseRefId}` : id);

/** La surcouche est-elle encore utile ? (le serveur n'a pas encore une visite aussi récente) */
export function surcoucheActive(s: Surcouche | undefined, d: DonneesEpingle): s is Surcouche {
  if (!s) return false;
  const vu = d.derniereVisite ? new Date(d.derniereVisite).getTime() : 0;
  return !(vu && vu >= s.at - 120_000 && d.statutCode === s.statutCode);
}

const PALETTE = ["#fef3c7", "#fcd34d", "#f59e0b", "#d97706", "#b45309", "#78350f"];

/** Couleur par valeur au rôle (terrain, sinon totale) : paliers 150 k$ → 750 k$ et plus. */
export function couleurValeur(v: number | null | undefined): string {
  if (typeof v !== "number") return NEUTRE;
  const paliers = [150_000, 250_000, 400_000, 550_000, 750_000];
  return PALETTE[paliers.filter((p) => v >= p).length];
}

/** Couleur par année de construction : vieille (pâle) → récente (foncée, cible terrassement 0-3 ans). */
export function couleurAnnee(a: number | null | undefined, anneeCourante = new Date().getFullYear()): string {
  if (typeof a !== "number") return NEUTRE;
  const age = anneeCourante - a;
  const paliers = [60, 40, 20, 10, 3];
  return PALETTE[paliers.filter((p) => age <= p).length];
}

export function couleurEpingle(d: DonneesEpingle, par: CouleurPar, s?: Surcouche): string {
  if (par === "valeur") return couleurValeur(d.valeurTerrain ?? d.valeur);
  if (par === "annee") return couleurAnnee(d.anneeConstruction);
  if (surcoucheActive(s, d)) return s.statutCode === "PAS_LA" ? couleurTentatives(s.couleur, s.tentatives) : s.couleur;
  if (d.bloquee) return BLOQUEE;
  if (d.couleur) return d.statutCode === "PAS_LA" && !d.categorie ? couleurTentatives(d.couleur, d.tentatives ?? 1) : d.couleur;
  return d.nouvelle ? "#60a5fa" : NEUTRE;
}

export function pictoEpingle(d: DonneesEpingle, s?: Surcouche): string | null {
  if (surcoucheActive(s, d)) return pictoStatut(s.statutCode, s.tentatives);
  if (d.nouvelle) return "+";
  return pictoStatut(d.statutCode, d.tentatives ?? 0);
}

/** Surcouche d'un statut posé maintenant (tentatives +1 pour Pas là). */
export function nouvelleSurcouche(statut: StatutVue, d: DonneesEpingle, maintenant: number): Surcouche {
  const tentative = statut.type === "TENTATIVE" || statut.type === "ACCROCHE";
  return { statutCode: statut.code, couleur: d.categorie && (statut.type === "LEAD" || statut.type === "RDV") ? d.categorie.couleur : statut.couleur, tentatives: tentative ? (d.tentatives ?? 0) + 1 : 0, at: maintenant };
}

export interface ContexteCognage {
  idClient: string;
  faitLe: Date;
  position?: { lat: number; lng: number; precisionM: number } | null;
  note?: string | null;
  revenirLe?: string | null;
  quartId?: string | null;
  /** Porte ajoutée à la main (appui long). */
  nouvellePorte?: { adresse: string; lat: number; lng: number } | null;
}

/** Entrée de cognage pour l'id d'une épingle : « ref:<idRqa> » → adresseRefId, sinon porteId (contrat D → E). */
export function entreeCognage(idPoint: string, statutCode: string, c: ContexteCognage): EntreeCognage {
  const cible: Pick<EntreeCognage, "porteId" | "adresseRefId" | "nouvellePorte"> = c.nouvellePorte
    ? { nouvellePorte: { adresse: c.nouvellePorte.adresse.trim().slice(0, 200), lat: c.nouvellePorte.lat, lng: c.nouvellePorte.lng } }
    : idPoint.startsWith("ref:") ? { adresseRefId: idPoint.slice(4) } : { porteId: idPoint };
  const note = c.note?.trim() ? c.note.trim().slice(0, 140) : null;
  return {
    idClient: c.idClient,
    ...cible,
    statutCode,
    faitLe: c.faitLe.toISOString(),
    lat: c.position?.lat ?? null,
    lng: c.position?.lng ?? null,
    precisionM: c.position ? Math.round(c.position.precisionM) : null,
    note,
    revenirLe: c.revenirLe ?? null,
    quartId: c.quartId ?? null,
  };
}

export interface Compteurs { quartId: string | null; portes: number; contacts: number; rdv: number; vues: string[] }

/** Compteurs du quart après un cognage (une porte comptée une fois). */
export function compter(c: Compteurs, cle: string, type: string): Compteurs {
  const nouvelle = !c.vues.includes(cle);
  return {
    ...c,
    portes: c.portes + (nouvelle ? 1 : 0),
    contacts: c.contacts + (TYPES_CONTACT.includes(type) ? 1 : 0),
    rdv: c.rdv + (type === "RDV" ? 1 : 0),
    vues: nouvelle ? [...c.vues, cle].slice(-2000) : c.vues,
  };
}

/** Dates proposées pour « Revenir » (heure de Québec approximée par l'heure du téléphone). */
export function datesRevenir(maintenant: Date): { libelle: string; iso: string }[] {
  const a = (jours: number, h: number) => { const d = new Date(maintenant); d.setDate(d.getDate() + jours); d.setHours(h, 0, 0, 0); return d; };
  const samedi = (() => { const d = new Date(maintenant); const n = (6 - d.getDay() + 7) % 7 || 7; return a(n, 10); })();
  const ce = a(0, 18);
  const liste = [
    ...(ce.getTime() > maintenant.getTime() + 3_600_000 ? [{ libelle: "Ce soir 18 h", iso: ce.toISOString() }] : []),
    { libelle: "Demain 18 h", iso: a(1, 18).toISOString() },
    { libelle: "Samedi 10 h", iso: samedi.toISOString() },
    { libelle: "Dans une semaine", iso: a(7, 18).toISOString() },
  ];
  return liste;
}
