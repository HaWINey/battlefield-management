/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T1.5, T5.1b, chantier F) — `sourcePoints` de <CartePap> pour la gestion :
 * GET /api/pap/portes de la zone visible, avec les paramètres du ciblage (filtres.ts). Module neutre (client).
 */
import type { ElementCarte, ZoneCarte } from "@/lib/pap/carte/types";
import { parametresFiltre, type FiltreCarte } from "./filtres";

/** Étendue maximale acceptée par l'API (lib/pap/portes.ts ETENDUE_MAX_DEG). */
export const ETENDUE_MAX_DEG = 0.25;

export interface EtatChargement {
  total: number;
  regroupe: boolean;
  tropLoin: boolean;
}

export function urlPortes(zone: ZoneCarte, zoom: number, filtre: FiltreCarte): string {
  const p = parametresFiltre(filtre);
  p.set("minLat", zone.minLat.toFixed(6));
  p.set("minLng", zone.minLng.toFixed(6));
  p.set("maxLat", zone.maxLat.toFixed(6));
  p.set("maxLng", zone.maxLng.toFixed(6));
  p.set("zoom", String(Math.round(zoom)));
  return `/api/pap/portes?${p.toString()}`;
}

/** Fabrique la source (à mémoriser par useCallback sur le filtre). `onEtat` reçoit le total et l'état du regroupement. */
export function creerSourcePortes(filtre: FiltreCarte, onEtat?: (e: EtatChargement, elements: ElementCarte[]) => void) {
  return async (zone: ZoneCarte, zoom: number, signal: AbortSignal): Promise<ElementCarte[]> => {
    if (zone.maxLat - zone.minLat > ETENDUE_MAX_DEG || zone.maxLng - zone.minLng > ETENDUE_MAX_DEG) {
      onEtat?.({ total: 0, regroupe: false, tropLoin: true }, []);
      return [];
    }
    const r = await fetch(urlPortes(zone, zoom, filtre), { signal, headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`Portes : HTTP ${r.status}`);
    const j = (await r.json()) as { regroupe: boolean; points: ElementCarte[]; total: number };
    onEtat?.({ total: j.total, regroupe: j.regroupe, tropLoin: false }, j.points);
    return j.points;
  };
}
