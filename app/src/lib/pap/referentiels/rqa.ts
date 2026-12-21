/**
 * Plan 18 (porte-à-porte), chantier A, T1.3 : lecture d'une ligne du Référentiel québécois des adresses (RQA, MRNF,
 * CC-BY 4.0) et règles de l'import (fonctions pures, testées dans rqa.test.ts).
 *
 * Source : https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/CSV/RQA_CSV.zip (un seul RQA.csv,
 * UTF-8 avec BOM, ~818 Mo compressé en nov. 2026). Colonnes lues : voir `LigneRqa`. Guide :
 * https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/Document/Guide_d_utilisation_RQA.pdf
 */
import { CODES_TERRITOIRE, categorieRetenue } from "./territoire";

export const URL_RQA_CSV = "https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/CSV/RQA_CSV.zip";
export const ATTRIBUTION_RQA = "Adresses : Référentiel québécois des adresses (RQA), MRNF, CC-BY 4.0";

/** Colonnes du CSV utilisées par l'import (les autres sont ignorées). */
export interface LigneRqa {
  identifiant_unique_adresse: string;
  date_fin: string;
  numero_municipal: string;
  numero_municipal_suffixe: string;
  numero_unite: string;
  code_postal: string;
  odonyme_recompose_normal: string;
  etat: string;
  categorie: string;
  nombre_unite: string;
  matricule_unite_evaluation: string;
  code_municipalite: string;
  nom_municipalite: string;
  longitude: string;
  latitude: string;
}

export const COLONNES_REQUISES: readonly (keyof LigneRqa)[] = [
  "identifiant_unique_adresse", "date_fin", "numero_municipal", "numero_municipal_suffixe", "numero_unite", "code_postal",
  "odonyme_recompose_normal", "etat", "categorie", "nombre_unite", "matricule_unite_evaluation", "code_municipalite",
  "nom_municipalite", "longitude", "latitude",
];

/** Champs d'AdresseRef qui viennent du RQA (le reste vient du rôle et n'est jamais écrasé par cet import). */
export interface AdresseRqa {
  id: string;
  matricule: string | null;
  numero: string;
  unite: string | null;
  rue: string;
  ville: string;
  codeMunicipalite: string;
  codePostal: string | null;
  lat: number;
  lng: number;
  categorie: string;
  nbUnites: number | null;
  /** Provisoire : `harmoniserBatiments` (SQL) l'aligne ensuite sur les autres adresses du même numéro. */
  idBatiment: string;
}

export type MotifRejet = "hors-territoire" | "categorie" | "retiree" | "non-certifiee" | "incomplete";

const vide = (s: string | undefined) => (s ?? "").trim();

/** Matricule valide du rôle : 18 chiffres (sinon null ; le RQA contient quelques valeurs à 7 chiffres). */
export function normaliserMatricule(m: string | undefined): string | null {
  const c = vide(m);
  return /^\d{18}$/.test(c) ? c : null;
}

/** « 120 » + « A » → « 120A » ; « 688 » + « 1/2 » → « 688 1/2 ». */
export function composerNumero(numero: string, suffixe: string): string {
  const n = vide(numero);
  const s = vide(suffixe);
  if (!s) return n;
  return /^[A-Za-z]{1,3}$/.test(s) ? `${n}${s.toUpperCase()}` : `${n} ${s}`;
}

/** « G0R3E0 » → « G0R 3E0 ». */
export function formaterCodePostal(cp: string): string | null {
  const c = vide(cp).toUpperCase().replace(/\s+/g, "");
  return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(c) ? `${c.slice(0, 3)} ${c.slice(3)}` : null;
}

/** Clé d'adresse du bâtiment (sans l'unité) : regroupe les logements d'un plex qui partagent la porte d'entrée. */
export function cleAdresse(numero: string, rue: string, codeMunicipalite: string): string {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9/]+/g, " ").trim();
  return `A:${codeMunicipalite}|${norm(rue)}|${norm(numero)}`;
}

/**
 * Identifiant de bâtiment : les 10 premiers chiffres du matricule (division, section, emplacement = position de
 * l'unité d'évaluation) quand il existe, sinon la clé d'adresse. Le matricule complet ne convient pas : chaque condo
 * a le sien (bâtiment/local), et les logements d'un plex n'en ont souvent pas (vérifié sur l'échantillon de Lévis).
 */
export function idBatimentProvisoire(matricule: string | null, numero: string, rue: string, codeMunicipalite: string): string {
  return matricule ? `M:${matricule.slice(0, 10)}` : cleAdresse(numero, rue, codeMunicipalite);
}

/** Ligne du CSV → adresse retenue, ou motif de rejet. */
export function lireLigneRqa(l: LigneRqa, aujourdHui: string = new Date().toISOString().slice(0, 10)): AdresseRqa | MotifRejet {
  const code = vide(l.code_municipalite);
  if (!CODES_TERRITOIRE.has(code)) return "hors-territoire";
  const etat = vide(l.etat);
  // date_fin : « 2025-11-20 10:19:25 » ou « 20251120… » selon la version ; une date passée = adresse retirée.
  const fin = vide(l.date_fin).replace(/\D/g, "").slice(0, 8);
  if (etat === "Détruite" || (fin && fin <= aujourdHui.replace(/-/g, ""))) return "retiree";
  if (etat !== "Certifiée") return "non-certifiee";
  const nbUnites = vide(l.nombre_unite) ? Math.trunc(Number(l.nombre_unite)) : null;
  const nb = nbUnites !== null && Number.isFinite(nbUnites) ? nbUnites : null;
  const categorie = vide(l.categorie);
  if (!categorieRetenue(categorie, nb)) return "categorie";
  const id = vide(l.identifiant_unique_adresse);
  const lat = Number(l.latitude);
  const lng = Number(l.longitude);
  const numero = composerNumero(l.numero_municipal, l.numero_municipal_suffixe);
  const rue = vide(l.odonyme_recompose_normal);
  if (!id || !numero || !rue || !Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) return "incomplete";
  const matricule = normaliserMatricule(l.matricule_unite_evaluation);
  return {
    id,
    matricule,
    numero,
    unite: vide(l.numero_unite) || null,
    rue,
    ville: vide(l.nom_municipalite),
    codeMunicipalite: code,
    codePostal: formaterCodePostal(l.code_postal),
    lat: Math.round(lat * 1e7) / 1e7,
    lng: Math.round(lng * 1e7) / 1e7,
    categorie,
    nbUnites: nb,
    idBatiment: idBatimentProvisoire(matricule, numero, rue, code),
  };
}

/** Champs comparés pour décider qu'une adresse a changé (idBatiment exclu : recalculé en SQL après l'import). */
export function adresseModifiee(nouv: AdresseRqa, anc: Omit<AdresseRqa, "idBatiment">): boolean {
  const proche = (a: number, b: number) => Math.abs(a - b) < 2e-7;
  return (
    nouv.matricule !== anc.matricule ||
    nouv.numero !== anc.numero ||
    nouv.unite !== anc.unite ||
    nouv.rue !== anc.rue ||
    nouv.ville !== anc.ville ||
    nouv.codeMunicipalite !== anc.codeMunicipalite ||
    nouv.codePostal !== anc.codePostal ||
    nouv.categorie !== anc.categorie ||
    nouv.nbUnites !== anc.nbUnites ||
    !proche(nouv.lat, anc.lat) ||
    !proche(nouv.lng, anc.lng)
  );
}

/**
 * Contrôle de volume (plan 18, T1.3) : refus si le nombre d'adresses retenues varie de plus de `seuil` par rapport au
 * dernier import OK. Premier import (aucun précédent) : accepté.
 */
export function controleVolume(n: number, precedent: number | null, seuil = 0.05): { ok: boolean; ecart: number | null } {
  if (precedent === null || precedent <= 0) return { ok: n > 0, ecart: null };
  const ecart = (n - precedent) / precedent;
  return { ok: Math.abs(ecart) <= seuil, ecart };
}
