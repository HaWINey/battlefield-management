/**
 * Position (lat/lng) d'une adresse, pour les temps de route. Photon (OpenStreetMap), comme l'orchestrateur,
 * centré sur Québec. Gardé en mémoire 30 jours (les échecs 1 h) pour ne pas redemander la même adresse.
 */
import type { Point } from "./calcul";

const cache = new Map<string, { point: Point | null; expire: number }>();

function cleAdresse(a: string): string {
  return a.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export async function positionAdresse(adresse: string | null | undefined): Promise<Point | null> {
  const q = (adresse ?? "").trim();
  if (q.length < 5) return null;
  const cle = cleAdresse(q);
  const c = cache.get(cle);
  if (c && c.expire > Date.now()) return c.point;
  let point: Point | null = null;
  let ok = false;
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=3&lang=fr&lat=46.8&lon=-71.2`;
    const r = await fetch(url, { headers: { "User-Agent": "BattlefieldCRM/1.0" }, signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      ok = true;
      const d = (await r.json()) as { features?: { geometry?: { coordinates?: [number, number] }; properties?: { countrycode?: string } }[] };
      const hit = (d.features ?? []).find((f) => f.properties?.countrycode === "CA" && f.geometry?.coordinates);
      if (hit) {
        const [lng, lat] = hit.geometry!.coordinates!;
        point = { lat, lng };
      }
    }
  } catch {
    /* réseau : on réessaiera plus tard */
  }
  if (cache.size > 5000) cache.delete(cache.keys().next().value as string);
  cache.set(cle, { point, expire: Date.now() + (point ? 30 * 86_400_000 : ok ? 6 * 3_600_000 : 3_600_000) });
  return point;
}

/** Lat/lng déjà connues (fiche lead), sinon position de l'adresse. */
export async function positionDe(opts: { lat?: number | null; lng?: number | null; adresse?: string | null; ville?: string | null }): Promise<Point | null> {
  if (typeof opts.lat === "number" && typeof opts.lng === "number" && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)) return { lat: opts.lat, lng: opts.lng };
  const adr = [opts.adresse, opts.ville].filter((x) => x && x.trim()).join(", ");
  return positionAdresse(adr || null);
}
