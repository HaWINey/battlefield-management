/**
 * Météo agrégée pour l'entreprise (région de Québec).
 * Combine DEUX sources gratuites et sans clé — Open-Meteo et MET Norway (api.met.no) —
 * en un seul affichage final, avec des insights orientés travaux extérieurs
 * (pluie, gel, fenêtres idéales pour pavage / excavation / aménagement).
 *
 * Le lieu est réglable dans l'interface (stocké dans AppSetting "weather_location",
 * géocodé via Open-Meteo) ; à défaut on prend les variables d'env, puis Lévis.
 * Tout est calculé côté serveur, avec un cache mémoire de 30 min par lieu.
 */

import { reglagesOrg } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

const DEFAULT_TZ = process.env.WEATHER_TZ ?? "America/Toronto";
const DEFAULT_LOC: WeatherLocation = {
  place: process.env.WEATHER_PLACE ?? "Lévis",
  lat: Number(process.env.WEATHER_LAT ?? "46.7382"),
  lon: Number(process.env.WEATHER_LON ?? "-71.1769"),
  tz: DEFAULT_TZ,
};

export interface WeatherLocation {
  place: string;
  lat: number;
  lon: number;
  tz: string;
}

export interface WeatherDay {
  date: string; // YYYY-MM-DD (local)
  label: string; // "lun 30"
  tMin: number;
  tMax: number;
  precipMm: number;
  precipProb: number; // 0-100
  windKmh: number;
  code: number;
  condition: string;
  icon: string;
  rainExpected: boolean;
  frost: boolean;
  workScore: number; // 0-100 : aptitude au travail extérieur
  workLabel: string; // Idéal / Correct / Difficile
  agreement: "accord" | "open-meteo" | "met" | "divergence";
}

export interface WeatherResult {
  place: string;
  updatedAt: string;
  sources: string[];
  current: { temp: number; feels: number; windKmh: number; precipMm: number; code: number; condition: string; icon: string };
  days: WeatherDay[];
  insights: { tone: "ok" | "warn" | "info"; text: string }[];
}

/**
 * Lieu courant : AppSetting de l'organisation → (opératrice seulement) env → Lévis. Autre organisation sans lieu
 * choisi : null (pas de météo, plutôt que celle de Lévis, le lieu de Exemple).
 */
export async function resolveLocation(): Promise<WeatherLocation | null> {
  try {
    const s = await (await reglagesOrg()).lire("weather_location");
    if (s !== null) {
      const v = JSON.parse(s);
      if (typeof v.lat === "number" && typeof v.lon === "number") {
        return { place: v.place ?? "—", lat: v.lat, lon: v.lon, tz: v.tz ?? DEFAULT_TZ };
      }
    }
  } catch {
    /* ignore : on retombe sur le défaut */
  }
  return (await getOrgId()) === ORG_OPERATEUR_ID ? DEFAULT_LOC : null;
}

/** Géocode un nom de ville et l'enregistre comme lieu météo. Renvoie le lieu résolu. */
export async function setWeatherLocationByName(name: string): Promise<WeatherLocation> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=fr`;
  const j = await fetchJson(url);
  const g = j.results?.[0];
  if (!g) throw new Error(`Lieu introuvable : ${name}`);
  const loc: WeatherLocation = {
    place: g.admin1 ? `${g.name}, ${g.admin1}` : g.name,
    lat: g.latitude,
    lon: g.longitude,
    tz: g.timezone ?? DEFAULT_TZ,
  };
  await (await reglagesOrg()).ecrire("weather_location", JSON.stringify(loc));
  cache = null; // invalider le cache
  return loc;
}

/** WMO weather code → libellé FR + emoji. */
function wmo(code: number): { condition: string; icon: string } {
  if (code === 0) return { condition: "Ensoleillé", icon: "☀️" };
  if (code === 1) return { condition: "Dégagé", icon: "🌤️" };
  if (code === 2) return { condition: "Partiellement nuageux", icon: "⛅" };
  if (code === 3) return { condition: "Couvert", icon: "☁️" };
  if (code === 45 || code === 48) return { condition: "Brouillard", icon: "🌫️" };
  if (code >= 51 && code <= 57) return { condition: "Bruine", icon: "🌦️" };
  if (code >= 61 && code <= 67) return { condition: "Pluie", icon: "🌧️" };
  if (code >= 71 && code <= 77) return { condition: "Neige", icon: "🌨️" };
  if (code >= 80 && code <= 82) return { condition: "Averses", icon: "🌧️" };
  if (code === 85 || code === 86) return { condition: "Averses de neige", icon: "🌨️" };
  if (code >= 95) return { condition: "Orages", icon: "⛈️" };
  return { condition: "Variable", icon: "🌥️" };
}

function dayLabel(dateIso: string, tz: string): string {
  return new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", timeZone: tz })
    .format(new Date(dateIso + "T12:00:00"));
}

function round(n: number, d = 0): number {
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
}

async function fetchJson(url: string, headers?: Record<string, string>): Promise<any> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 8000);
  try {
    const r = await fetch(url, { headers, signal: c.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/** Open-Meteo : courant + 7 jours. */
async function fromOpenMeteo(loc: WeatherLocation) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
    `&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max` +
    `&timezone=${encodeURIComponent(loc.tz)}&forecast_days=7`;
  const j = await fetchJson(url);
  const d = j.daily;
  const days = (d.time as string[]).map((date, i) => ({
    date,
    tMin: d.temperature_2m_min[i] as number,
    tMax: d.temperature_2m_max[i] as number,
    precipMm: (d.precipitation_sum[i] ?? 0) as number,
    precipProb: (d.precipitation_probability_max[i] ?? 0) as number,
    windKmh: (d.wind_speed_10m_max[i] ?? 0) as number,
    code: (d.weather_code[i] ?? 0) as number,
  }));
  return {
    current: {
      temp: j.current.temperature_2m as number,
      feels: j.current.apparent_temperature as number,
      precipMm: (j.current.precipitation ?? 0) as number,
      windKmh: (j.current.wind_speed_10m ?? 0) as number,
      code: (j.current.weather_code ?? 0) as number,
    },
    days,
  };
}

/** MET Norway (compact) : agrégé en jours locaux pour recouper Open-Meteo. */
async function fromMet(loc: WeatherLocation) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${loc.lat}&lon=${loc.lon}`;
  const j = await fetchJson(url, { "User-Agent": `CRM/1.0${process.env.NOTIFY_ADMIN_EMAIL ? ` ${process.env.NOTIFY_ADMIN_EMAIL}` : ""}` });
  const series = j.properties?.timeseries ?? [];
  const byDay = new Map<string, { temps: number[]; winds: number[]; precip: number }>();
  for (const s of series) {
    const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: loc.tz }).format(new Date(s.time)); // YYYY-MM-DD
    const det = s.data?.instant?.details ?? {};
    const p = s.data?.next_1_hours?.details?.precipitation_amount ?? s.data?.next_6_hours?.details?.precipitation_amount ?? 0;
    const e = byDay.get(localDate) ?? { temps: [], winds: [], precip: 0 };
    if (typeof det.air_temperature === "number") e.temps.push(det.air_temperature);
    if (typeof det.wind_speed === "number") e.winds.push(det.wind_speed * 3.6); // m/s → km/h
    e.precip += typeof p === "number" ? p : 0;
    byDay.set(localDate, e);
  }
  const days: Record<string, { tMin: number; tMax: number; precipMm: number; windKmh: number }> = {};
  for (const [date, e] of byDay) {
    if (!e.temps.length) continue;
    days[date] = {
      tMin: Math.min(...e.temps),
      tMax: Math.max(...e.temps),
      precipMm: e.precip,
      windKmh: e.winds.length ? Math.max(...e.winds) : 0,
    };
  }
  return { current: series[0]?.data?.instant?.details ?? null, days };
}

function workability(tMin: number, tMax: number, precipMm: number, precipProb: number, windKmh: number) {
  let s = 100;
  s -= Math.min(50, precipMm * 9);
  if (precipProb >= 60) s -= 18;
  else if (precipProb >= 40) s -= 8;
  if (tMax < 0) s -= 40;
  else if (tMax < 5) s -= 15;
  if (tMin <= 0) s -= 12;
  if (windKmh >= 50) s -= 28;
  else if (windKmh >= 35) s -= 14;
  s = Math.max(0, Math.min(100, Math.round(s)));
  const label = s >= 70 ? "Idéal" : s >= 45 ? "Correct" : "Difficile";
  return { workScore: s, workLabel: label };
}

let cache: { at: number; key: string; data: WeatherResult } | null = null;
const TTL_MS = 30 * 60 * 1000;

export async function getWeather(): Promise<WeatherResult | null> {
  const loc = await resolveLocation();
  if (!loc) return null;
  const key = `${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}`;
  if (cache && cache.key === key && Date.now() - cache.at < TTL_MS) return cache.data;

  const [omRes, metRes] = await Promise.allSettled([fromOpenMeteo(loc), fromMet(loc)]);
  if (omRes.status !== "fulfilled") {
    // Open-Meteo est la source primaire : sans elle, on garde l'ancien cache si dispo.
    return cache?.key === key ? cache.data : null;
  }
  const om = omRes.value;
  const met = metRes.status === "fulfilled" ? metRes.value : null;
  const sources = ["Open-Meteo", ...(met ? ["MET Norway"] : [])];

  const days: WeatherDay[] = om.days.map((d) => {
    const m = met?.days[d.date];
    // Agrégation : moyenne des deux sources quand disponibles.
    const tMin = m ? (d.tMin + m.tMin) / 2 : d.tMin;
    const tMax = m ? (d.tMax + m.tMax) / 2 : d.tMax;
    const precipMm = m ? (d.precipMm + m.precipMm) / 2 : d.precipMm;
    const windKmh = m ? Math.max(d.windKmh, m.windKmh) : d.windKmh;
    const precipProb = d.precipProb;
    const { condition, icon } = wmo(d.code);
    const rainExpected = precipMm >= 1.5 || precipProb >= 50;
    // Divergence : une source voit de la pluie, pas l'autre.
    let agreement: WeatherDay["agreement"] = met ? "accord" : "open-meteo";
    if (m) {
      const omRain = d.precipMm >= 1;
      const metRain = m.precipMm >= 1;
      if (omRain !== metRain) agreement = "divergence";
    }
    const { workScore, workLabel } = workability(tMin, tMax, precipMm, precipProb, windKmh);
    return {
      date: d.date,
      label: dayLabel(d.date, loc.tz),
      tMin: round(tMin),
      tMax: round(tMax),
      precipMm: round(precipMm, 1),
      precipProb: round(precipProb),
      windKmh: round(windKmh),
      code: d.code,
      condition,
      icon,
      rainExpected,
      frost: tMin <= 0,
      workScore,
      workLabel,
      agreement,
    };
  });

  // Courant : moyenne Open-Meteo + MET (instant) quand possible.
  const mc = met?.current;
  const curTemp = mc?.air_temperature != null ? (om.current.temp + mc.air_temperature) / 2 : om.current.temp;
  const curWind = mc?.wind_speed != null ? Math.max(om.current.windKmh, mc.wind_speed * 3.6) : om.current.windKmh;
  const curMeta = wmo(om.current.code);

  const result: WeatherResult = {
    place: loc.place,
    updatedAt: new Date().toISOString(),
    sources,
    current: {
      temp: round(curTemp),
      feels: round(om.current.feels),
      windKmh: round(curWind),
      precipMm: round(om.current.precipMm, 1),
      code: om.current.code,
      condition: curMeta.condition,
      icon: curMeta.icon,
    },
    days,
    insights: buildInsights(days),
  };

  cache = { at: Date.now(), key, data: result };
  return result;
}

/** Insights en français, orientés chantier. */
function buildInsights(days: WeatherDay[]): { tone: "ok" | "warn" | "info"; text: string }[] {
  const out: { tone: "ok" | "warn" | "info"; text: string }[] = [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  // Prochaine pluie significative
  const rain = days.find((d) => d.rainExpected);
  if (rain) {
    out.push({
      tone: "warn",
      text: `🌧️ Pluie ${cap(rain.label)} (${rain.precipMm} mm, ${rain.precipProb}%) — prévoir l'intérieur, éviter pavage/asphalte ce jour-là.`,
    });
  } else {
    out.push({ tone: "ok", text: "🌤️ Aucune pluie significative prévue sur 7 jours — bon pour les travaux extérieurs." });
  }

  // Gel
  const frost = days.find((d) => d.frost);
  if (frost) {
    out.push({
      tone: "warn",
      text: `❄️ Gel possible ${cap(frost.label)} (${frost.tMin}°C) — risque pour béton/asphalte frais et plantations.`,
    });
  }

  // Meilleure fenêtre de travail (plus longue série de jours « Idéal »)
  let best: { start: number; len: number } | null = null;
  let cur = { start: 0, len: 0 };
  days.forEach((d, i) => {
    if (d.workScore >= 70) {
      if (cur.len === 0) cur.start = i;
      cur.len++;
      if (!best || cur.len > best.len) best = { start: cur.start, len: cur.len };
    } else {
      cur = { start: 0, len: 0 };
    }
  });
  if (best) {
    const b = best as { start: number; len: number };
    const s = days[b.start];
    const e = days[b.start + b.len - 1];
    const win = b.len === 1 ? cap(s.label) : `${cap(s.label)} → ${cap(e.label)}`;
    out.push({ tone: "ok", text: `✅ Belle fenêtre ${win} : sec et favorable — idéal excavation, pavage, aménagement.` });
  }

  // Vent fort
  const wind = days.find((d) => d.windKmh >= 45);
  if (wind) {
    out.push({ tone: "info", text: `💨 Vent fort ${cap(wind.label)} (${wind.windKmh} km/h) — prudence avec levage/échafaudage.` });
  }

  // Divergence de sources
  const div = days.find((d) => d.agreement === "divergence");
  if (div) {
    out.push({ tone: "info", text: `⚠️ Les sources divergent sur ${cap(div.label)} (incertitude sur la pluie) — à surveiller.` });
  }

  return out;
}
