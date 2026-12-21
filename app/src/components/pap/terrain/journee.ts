/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T4.1) — « Télécharger ma journée » : GET /api/pap/ma-journee gardé dans
 * IndexedDB (clé « journee »), puis les tuiles de la carte des territoires du jour demandées une fois pour que le
 * service worker (public/sw-terrain.js) les garde par plage. Téléchargement automatique le matin au premier lancement.
 * `doitTelecharger` et `portesHorsLigne` sont PURES (testées).
 */
import type { MaJournee } from "@/lib/pap/equipe";
import type { ElementCarte, PointCarte, ZoneCarte } from "@/lib/pap/carte/types";
import type { FiltreCible } from "@/lib/pap/portes";
import { boiteDe, dansZone, tuilesDe } from "./geo";

export interface JourneeLocale { journee: MaJournee; telechargeeLe: string; tuiles: number }

/** Clé du jour à Québec (AAAA-MM-JJ). */
export const jourQuebec = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);

/** Retélécharger ? Aucune journée, journée d'un autre jour (le matin), ou plus de 6 h. */
export function doitTelecharger(j: Pick<JourneeLocale, "telechargeeLe"> | null, maintenant: Date): boolean {
  if (!j) return true;
  const t = new Date(j.telechargeeLe);
  if (!Number.isFinite(t.getTime())) return true;
  if (jourQuebec(t) !== jourQuebec(maintenant)) return true;
  return maintenant.getTime() - t.getTime() > 6 * 3_600_000;
}

/** Filtre de ciblage appliqué aux portes gardées (même règle que lib/pap/portes.ts passeFiltre). */
export function passeFiltreLocal(d: Record<string, unknown>, f: FiltreCible): boolean {
  const n = (k: string) => (typeof d[k] === "number" ? (d[k] as number) : null);
  const borne = (x: number | null, min?: number, max?: number) => (min === undefined && max === undefined) || (x !== null && (min === undefined || x >= min) && (max === undefined || x <= max));
  return borne(n("valeur"), f.valeurMin, f.valeurMax)
    && borne(n("valeurTerrain"), f.valeurTerrainMin, f.valeurTerrainMax)
    && borne(n("valeurBatiment"), f.valeurBatimentMin, f.valeurBatimentMax)
    && borne(n("aireTerrainM2"), f.aireTerrainMin)
    && borne(n("anneeConstruction"), f.anneeMin, f.anneeMax)
    && (f.achatDepuis === undefined || (typeof d.dateInscription === "string" && d.dateInscription >= f.achatDepuis));
}

/** Épingles hors ligne : portes de la journée dans la zone visible, filtrées (au plus 3 000). */
export function portesHorsLigne(j: MaJournee | null, zone: ZoneCarte, filtre: FiltreCible): ElementCarte[] {
  if (!j) return [];
  const out: PointCarte[] = [];
  for (const p of j.portes) {
    if (!dansZone(p, zone) || !passeFiltreLocal(p.donnees, filtre)) continue;
    out.push(p);
    if (out.length >= 3000) break;
  }
  return out;
}

const ZOOMS_TUILES = [11, 12, 13, 14, 15, 16];
const MAX_TUILES = 1500;

/**
 * Demande les tuiles des territoires (zooms 11 à 16, 1 500 au plus) : le service worker les garde. Sans service worker
 * (premier lancement), c'est le cache HTTP du navigateur qui les garde (cache long des tuiles). Retourne le nombre.
 */
export async function prechargerTuiles(j: MaJournee, urlTuiles = "/api/pap/tuiles/region.pmtiles", signal?: AbortSignal): Promise<number> {
  const boite = boiteDe(j.territoires.map((t) => t.polygone));
  if (!boite) return 0;
  const marge = { minLat: boite.minLat - 0.003, maxLat: boite.maxLat + 0.003, minLng: boite.minLng - 0.004, maxLng: boite.maxLng + 0.004 };
  const { PMTiles } = await import("pmtiles");
  const archive = new PMTiles(urlTuiles);
  const entete = await archive.getHeader();
  const liste = ZOOMS_TUILES.filter((z) => z >= entete.minZoom && z <= entete.maxZoom).flatMap((z) => tuilesDe(marge, z)).slice(0, MAX_TUILES);
  let n = 0;
  for (let i = 0; i < liste.length; i += 6) {
    if (signal?.aborted) break;
    await Promise.all(liste.slice(i, i + 6).map(([z, x, y]) => archive.getZxy(z, x, y, signal).then(() => { n++; }).catch(() => undefined)));
  }
  // Polices des étiquettes (latin et accents).
  await Promise.all(["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"].flatMap((f) => ["0-255", "256-511", "8192-8447"].map((r) => fetch(`/api/pap/tuiles/polices/${encodeURIComponent(f)}/${r}.pbf`, { credentials: "same-origin" }).catch(() => undefined))));
  return n;
}
