/**
 * Plan 18 (porte-à-porte), chantier A, T5.1 (partie permis) : lecture des « Permis délivrés à la Ville de Québec »
 * (Données Québec, CC-BY 4.0, mise à jour hebdomadaire) — fonctions pures, testées dans permis.test.ts.
 *
 * CSV : NUMERO_PERMIS,DATE_DELIVRANCE,ADRESSE_TRAVAUX,DOMAINE,LOTS_IMPACTES,TYPE_PERMIS,ARRONDISSEMENT,RAISON,LONGITUDE,LATITUDE
 * Un même permis peut revenir sur plusieurs lignes (plusieurs raisons, ou ligne répétée) : on les fusionne par numéro.
 * Aucun nom dans ce jeu de données.
 */

export const URL_PERMIS_QUEBEC_CSV =
  "https://www.donneesquebec.ca/recherche/dataset/879abf6e-c6b2-430a-b44a-16335467c6f6/resource/9555031e-cfc5-4b78-bec9-4ab84b549f67/download/vdq-permis.csv";
export const ATTRIBUTION_PERMIS = "Permis : Ville de Québec, Données Québec, CC-BY 4.0";

export interface LignePermis {
  NUMERO_PERMIS: string;
  DATE_DELIVRANCE: string;
  ADRESSE_TRAVAUX: string;
  DOMAINE: string;
  TYPE_PERMIS: string;
  ARRONDISSEMENT: string;
  RAISON: string;
  LONGITUDE: string;
  LATITUDE: string;
}

export interface PermisLu {
  id: string;
  /** AAAA-MM-JJ */
  date: string;
  adresse: string;
  domaine: string | null;
  raison: string | null;
  typePermis: string | null;
  arrondissement: string | null;
  lat: number | null;
  lng: number | null;
}

const t = (s: string | undefined) => (s ?? "").trim();
const ouNull = (s: string | undefined) => t(s) || null;

export function lireLignePermis(l: LignePermis): PermisLu | null {
  const id = t(l.NUMERO_PERMIS);
  const date = t(l.DATE_DELIVRANCE).slice(0, 10);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const lat = Number(t(l.LATITUDE));
  const lng = Number(t(l.LONGITUDE));
  const geoOk = t(l.LATITUDE) !== "" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && lat !== 0;
  return {
    id,
    date,
    adresse: t(l.ADRESSE_TRAVAUX).replace(/\s+/g, " "),
    domaine: ouNull(l.DOMAINE),
    raison: ouNull(l.RAISON),
    typePermis: ouNull(l.TYPE_PERMIS),
    arrondissement: ouNull(l.ARRONDISSEMENT),
    lat: geoOk ? lat : null,
    lng: geoOk ? lng : null,
  };
}

/** Fusionne deux lignes du même permis : raisons distinctes jointes par « ; », date la plus ancienne. */
export function fusionnerPermis(a: PermisLu, b: PermisLu): PermisLu {
  const raisons = [...new Set([a.raison, b.raison].flatMap((r) => (r ? r.split(" ; ") : [])))];
  return {
    ...a,
    date: a.date <= b.date ? a.date : b.date,
    raison: raisons.length ? raisons.join(" ; ") : null,
    domaine: a.domaine ?? b.domaine,
    typePermis: a.typePermis ?? b.typePermis,
    arrondissement: a.arrondissement ?? b.arrondissement,
    lat: a.lat ?? b.lat,
    lng: a.lng ?? b.lng,
  };
}
