/**
 * Plan 18 (porte-à-porte), chantier A → tous les chantiers : lecture des référentiels publics (contrat
 * docs/plan/18-porte-a-porte-contrats.md, « A → tout le monde »).
 *
 * AdresseRef et PermisVille sont des tables de la PLATEFORME (sans organizationId, sans RLS) : lues par
 * `prismaPlateforme`, en SQL indexé sur (lat, lng) ; le filtrage fin (distance, polygone) se fait ensuite en mémoire
 * (lib/pap/referentiels/geo.ts : lancer de rayon maison tant que @turf n'est pas ajouté par le chantier B).
 * Aucun nom de propriétaire n'existe dans ces tables.
 */
import { Prisma } from "@prisma/client";
import { prismaPlateforme } from "@/lib/prisma";
import { boiteAutour, boitePolygone, boiteValide, dansRayon, plusProche, pointDansPolygone, type Boite, type PolygoneGeo } from "./geo";

export interface AdresseCarte {
  id: string; lat: number; lng: number; numero: string; unite: string | null; rue: string; ville: string;
  codeMunicipalite: string; idBatiment: string; anneeConstruction: number | null; nbLogements: number | null;
  valeur: number | null; valeurTerrain: number | null; valeurBatiment: number | null; aireTerrainM2: number | null;
  dateInscription: string | null /* AAAA-MM-JJ */; categorie: string | null;
}

export const LIMITE_DEFAUT = 5000;
/** Plafond dur d'une requête (un polygone de quartier entier reste sous ce nombre). */
export const LIMITE_MAX = 50_000;

const COLONNES = Prisma.sql`id, lat, lng, numero, unite, rue, ville, "codeMunicipalite", "idBatiment", "anneeConstruction",
  "nbLogements", valeur, "valeurTerrain", "valeurBatiment", "aireTerrainM2", to_char("dateInscription", 'YYYY-MM-DD') AS "dateInscription", categorie`;

async function dansBoite(z: Boite, limite: number): Promise<AdresseCarte[]> {
  if (!boiteValide(z)) throw new Error("Zone invalide");
  const n = Math.max(1, Math.min(LIMITE_MAX, Math.trunc(limite)));
  return prismaPlateforme.$queryRaw<AdresseCarte[]>`
    SELECT ${COLONNES} FROM "AdresseRef"
    WHERE lat BETWEEN ${z.minLat} AND ${z.maxLat} AND lng BETWEEN ${z.minLng} AND ${z.maxLng}
    ORDER BY lat, lng, id LIMIT ${n}`;
}

/** Adresses de la zone visible (au plus `limite`, 5 000 par défaut). */
export async function adressesDansZone(
  z: { minLat: number; minLng: number; maxLat: number; maxLng: number },
  limite: number = LIMITE_DEFAUT,
): Promise<AdresseCarte[]> {
  return dansBoite(z, limite);
}

/** Adresse la plus proche d'un point (appui long, cognage hors épingle), à `rayonM` au plus (30 m par défaut). */
export async function adressePlusProche(lat: number, lng: number, rayonM: number = 30): Promise<AdresseCarte | null> {
  const r = Math.max(1, Math.min(500, rayonM));
  return plusProche(await dansBoite(boiteAutour(lat, lng, r), 2000), lat, lng, r);
}

/** Adresses dans un polygone (territoire) : boîte englobante en SQL, puis point-dans-polygone. */
export async function adressesDansPolygone(polygone: PolygoneGeo): Promise<AdresseCarte[]> {
  const candidates = await dansBoite(boitePolygone(polygone), LIMITE_MAX);
  return candidates.filter((a) => pointDansPolygone(a.lat, a.lng, polygone));
}

/** Permis de la Ville de Québec à `rayonM` d'un point, délivrés depuis `depuis`, du plus récent au plus ancien. */
export async function permisPres(
  lat: number,
  lng: number,
  rayonM: number,
  depuis: Date,
): Promise<{ date: string; raison: string | null; domaine: string | null }[]> {
  const r = Math.max(1, Math.min(5000, rayonM));
  const z = boiteAutour(lat, lng, r);
  const lignes = await prismaPlateforme.$queryRaw<{ date: string; raison: string | null; domaine: string | null; lat: number; lng: number }[]>`
    SELECT to_char(date, 'YYYY-MM-DD') AS date, raison, domaine, lat, lng FROM "PermisVille"
    WHERE lat BETWEEN ${z.minLat} AND ${z.maxLat} AND lng BETWEEN ${z.minLng} AND ${z.maxLng} AND date >= ${depuis}::date
    ORDER BY date DESC LIMIT 500`;
  return dansRayon(lignes, lat, lng, r).map(({ date, raison, domaine }) => ({ date, raison, domaine }));
}
