/**
 * Temps de route (voiture) entre deux points.
 *  1. OSRM auto-hébergé (OSRM_URL, carte de la région) : gratuit, rapide, les adresses ne sortent pas.
 *  2. Google Routes (TRAFFIC_AWARE, heure de départ) : trafic prévu, heures de pointe — seulement quand le
 *     trafic est demandé, avec plafond mensuel (compteur de PLATEFORME « trajets:appels:AAAA-MM », clé commune).
 *  3. Secours : vol d'oiseau × 1,35 à 50 km/h.
 * Résultats gardés en mémoire. OSRM : 7 jours. Google : 7 jours par « trafic type » = paire de points + tranche
 * de 30 min (heure de Québec) + semaine / fin de semaine — le trafic prévu par Google pour une date future est
 * justement le trafic habituel à cette heure ; ça limite les appels quand le bot teste des centaines de créneaux.
 */
import { journal } from "@/lib/journal";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { sqlOrg } from "@/lib/prisma";
import { ORG_PLATEFORME_ID } from "@/lib/organisation/plateforme";
import { minutesVolOiseau, type Point, type Trajeteur } from "./calcul";

const OSRM_URL = () => (process.env.OSRM_URL ?? "http://osrm:5000").replace(/\/$/, "");
const CLE_GOOGLE = () => process.env.GOOGLE_PLACES_API_KEY?.trim() ?? "";

function plafondGoogle(): number {
  const n = Number(process.env.TRAJETS_MAX_APPELS_MOIS);
  return Number.isFinite(n) && n >= 0 && process.env.TRAJETS_MAX_APPELS_MOIS ? n : 3000;
}

const cache = new Map<string, { minutes: number; expire: number }>();
const MAX_CACHE = 20_000;

function lireCache(cle: string): number | null {
  const v = cache.get(cle);
  if (!v) return null;
  if (v.expire < Date.now()) {
    cache.delete(cle);
    return null;
  }
  return v.minutes;
}

function ecrireCache(cle: string, minutes: number, dureeMs: number) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(cle, { minutes, expire: Date.now() + dureeMs });
}

const p = (x: Point) => `${x.lat.toFixed(4)},${x.lng.toFixed(4)}`;

/** Minutes de route sans trafic (OSRM), ou null si le service ne répond pas. */
export async function minutesOsrm(de: Point, a: Point): Promise<number | null> {
  const cle = `osrm|${p(de)}|${p(a)}`;
  const c = lireCache(cle);
  if (c !== null) return c;
  try {
    const url = `${OSRM_URL()}/route/v1/driving/${de.lng},${de.lat};${a.lng},${a.lat}?overview=false&alternatives=false&steps=false`;
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const d = (await r.json()) as { code?: string; routes?: { duration?: number }[] };
    const s = d.routes?.[0]?.duration;
    if (d.code !== "Ok" || typeof s !== "number") return null;
    const minutes = s / 60;
    ecrireCache(cle, minutes, 7 * 86_400_000);
    return minutes;
  } catch {
    return null;
  }
}

/** Réserve un appel Google dans le plafond mensuel (atomique). false = plafond atteint. */
async function reserverAppelGoogle(): Promise<boolean> {
  const compteur = `trajets:appels:${new Date().toISOString().slice(0, 7)}`;
  const [{ n }] = await sqlOrg(ORG_PLATEFORME_ID).$queryRaw<{ n: number }[]>`
    insert into "AppSetting"("organizationId", key, value) values (${ORG_PLATEFORME_ID}, ${compteur}, '1')
    on conflict ("organizationId", key) do update set value = ("AppSetting".value::int + 1)::text
    returning value::int as n`;
  if (n > plafondGoogle()) {
    await sqlOrg(ORG_PLATEFORME_ID).$executeRaw`update "AppSetting" set value = (value::int - 1)::text where "organizationId" = ${ORG_PLATEFORME_ID} and key = ${compteur}`;
    return false;
  }
  return true;
}

let plafondSignale = "";

/** Minutes de route avec le trafic prévu à l'heure de départ (Google), ou null. */
export async function minutesGoogle(de: Point, a: Point, depart: Date): Promise<number | null> {
  const cleApi = CLE_GOOGLE();
  if (!cleApi) return null;
  // Google refuse un départ dans le passé : on prend maintenant (trafic actuel).
  const quand = new Date(Math.max(depart.getTime(), Date.now() + 60_000));
  const q = partiesQuebec(quand);
  const finSemaine = [0, 6].includes(new Date(Date.UTC(q.annee, q.mois - 1, q.jour)).getUTCDay());
  const cle = `google|${p(de)}|${p(a)}|${finSemaine ? "fds" : "sem"}|${q.heure * 2 + (q.minute >= 30 ? 1 : 0)}`;
  const c = lireCache(cle);
  if (c !== null) return c;
  try {
    if (!(await reserverAppelGoogle())) {
      const mois = new Date().toISOString().slice(0, 7);
      if (plafondSignale !== mois) {
        plafondSignale = mois;
        journal.warn(`[trajets] plafond mensuel Google atteint (${plafondGoogle()}) : OSRM seulement jusqu'au mois prochain`);
      }
      return null;
    }
    const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": cleApi, "X-Goog-FieldMask": "routes.duration" },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: de.lat, longitude: de.lng } } },
        destination: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        departureTime: quand.toISOString(),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) {
      journal.warn(`[trajets] Google Routes HTTP ${r.status}`);
      return null;
    }
    const d = (await r.json()) as { routes?: { duration?: string }[] };
    const s = Number.parseFloat(d.routes?.[0]?.duration ?? "");
    if (!Number.isFinite(s)) return null;
    const minutes = s / 60;
    ecrireCache(cle, minutes, 7 * 86_400_000);
    return minutes;
  } catch (e) {
    journal.warn(`[trajets] Google Routes : ${(e as Error).message}`);
    return null;
  }
}

/** Minutes de route : Google (trafic) si demandé, sinon / à défaut OSRM, sinon vol d'oiseau. */
export async function minutesRoute(de: Point, a: Point, depart: Date, opts: { trafic?: boolean } = {}): Promise<number> {
  if (Math.abs(de.lat - a.lat) < 1e-4 && Math.abs(de.lng - a.lng) < 1e-4) return 0;
  if (opts.trafic) {
    const g = await minutesGoogle(de, a, depart);
    if (g !== null) return g;
  }
  return (await minutesOsrm(de, a)) ?? minutesVolOiseau(de, a);
}

/** Trajeteur pour le module de calcul. */
export function trajeteur(opts: { trafic?: boolean } = {}): Trajeteur {
  return (de, a, depart) => minutesRoute(de, a, depart, opts);
}
