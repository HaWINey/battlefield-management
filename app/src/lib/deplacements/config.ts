/**
 * Réglages des déplacements (par organisation) : AppSetting « deplacements:config » (JSON).
 * Adresse du bureau (point de départ par défaut), marge, retour au bureau, trafic Google.
 */
import { reglagesOrg } from "@/lib/reglages";
import { CONFIG_DEFAUT, type ConfigDeplacements } from "./calcul";

export const CLE_CONFIG = "deplacements:config";

function nombre(v: unknown, defaut: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : defaut;
}

/** Valide un objet quelconque (JSON lu, formulaire) en configuration complète. */
export function normaliserConfig(brut: unknown): ConfigDeplacements {
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const b = o.bureau as { lat?: unknown; lng?: unknown } | null | undefined;
  const lat = Number(b?.lat);
  const lng = Number(b?.lng);
  return {
    adresseBureau: typeof o.adresseBureau === "string" ? o.adresseBureau.trim().slice(0, 300) : "",
    bureau: b && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null,
    margeMin: nombre(o.margeMin, CONFIG_DEFAUT.margeMin, 0, 120),
    retourBureau: typeof o.retourBureau === "boolean" ? o.retourBureau : CONFIG_DEFAUT.retourBureau,
    traficGoogle: typeof o.traficGoogle === "boolean" ? o.traficGoogle : CONFIG_DEFAUT.traficGoogle,
    tamponMin: nombre(o.tamponMin, CONFIG_DEFAUT.tamponMin, 0, 240),
    trajetInconnuMin: nombre(o.trajetInconnuMin, CONFIG_DEFAUT.trajetInconnuMin, 0, 240),
    retourBureauApresMin: nombre(o.retourBureauApresMin, CONFIG_DEFAUT.retourBureauApresMin, 30, 720),
  };
}

export async function lireConfigDeplacements(): Promise<ConfigDeplacements> {
  const brut = await (await reglagesOrg()).lire(CLE_CONFIG);
  if (!brut) return { ...CONFIG_DEFAUT };
  try {
    return normaliserConfig(JSON.parse(brut));
  } catch {
    return { ...CONFIG_DEFAUT };
  }
}

export async function ecrireConfigDeplacements(c: ConfigDeplacements): Promise<void> {
  await (await reglagesOrg()).ecrire(CLE_CONFIG, JSON.stringify(normaliserConfig(c)));
}
