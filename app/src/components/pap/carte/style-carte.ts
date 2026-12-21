/**
 * Porte-à-porte, carte : style du fond de carte (plan 18, choix T-B, ticket T1.5, chantier B).
 *
 * Fond Protomaps (OpenStreetMap) en français (`name:fr`, puis le nom local), tuiles et polices servies par le CRM
 * (/api/pap/tuiles/…) : aucune requête vers l'extérieur. Pas de sprite : on retire les couches qui en ont besoin
 * (points d'intérêt, écussons d'autoroute, flèches de sens unique), inutiles au porte-à-porte et encombrantes.
 * Les numéros civiques (`address_label`) sont gardés : c'est ce que le vendeur cherche.
 *
 * Deux saveurs :
 *  - normale : « light » de Protomaps ;
 *  - plein soleil : fond blanc, routes grises foncées, étiquettes noires à halo blanc (contraste élevé).
 */
import { layers, namedFlavor, type Flavor } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

export const SOURCE_FOND = "protomaps";
const COUCHES_SANS_SPRITE = new Set(["pois", "roads_shields", "roads_oneway"]);

export const ATTRIBUTION_FOND =
  '<a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

function saveurPleinSoleil(): Flavor {
  const b = namedFlavor("white");
  return {
    ...b,
    background: "#ffffff",
    earth: "#ffffff",
    water: "#a5c8f0",
    park_a: "#e3f1e3",
    park_b: "#e3f1e3",
    wood_a: "#e3f1e3",
    wood_b: "#e3f1e3",
    buildings: "#e2e4e8",
    minor_service: "#b8bcc4",
    minor_a: "#9aa0aa",
    minor_b: "#9aa0aa",
    link: "#7b818c",
    major: "#6b7280",
    highway: "#4b5563",
    minor_casing: "#ffffff",
    minor_service_casing: "#ffffff",
    link_casing: "#ffffff",
    major_casing_early: "#ffffff",
    major_casing_late: "#ffffff",
    highway_casing_early: "#ffffff",
    highway_casing_late: "#ffffff",
    railway: "#6b7280",
    boundaries: "#4b5563",
    roads_label_minor: "#000000",
    roads_label_minor_halo: "#ffffff",
    roads_label_major: "#000000",
    roads_label_major_halo: "#ffffff",
    subplace_label: "#000000",
    subplace_label_halo: "#ffffff",
    city_label: "#000000",
    city_label_halo: "#ffffff",
    state_label: "#000000",
    state_label_halo: "#ffffff",
    address_label: "#111111",
    address_label_halo: "#ffffff",
    pois: undefined,
  };
}

/** Couches du fond de carte (sans celles qui demandent un sprite). */
export function couchesFond(pleinSoleil: boolean): LayerSpecification[] {
  const saveur = pleinSoleil ? saveurPleinSoleil() : { ...namedFlavor("light"), pois: undefined };
  return (layers(SOURCE_FOND, saveur, { lang: "fr" }) as LayerSpecification[]).filter((c) => !COUCHES_SANS_SPRITE.has(c.id));
}

/** URL absolue (MapLibre et le protocole pmtiles travaillent mieux avec des URL complètes). */
export function urlAbsolue(url: string): string {
  if (typeof window === "undefined") return url;
  return new URL(url, window.location.origin).href.replace(/%7B/gi, "{").replace(/%7D/gi, "}");
}

export interface OptionsStyle {
  urlTuiles: string;
  urlPolices: string;
  pleinSoleil: boolean;
  /** Couches et sources de la carte PAP, ajoutées par-dessus le fond. */
  sources: StyleSpecification["sources"];
  couches: LayerSpecification[];
}

/** Style complet : fond + couches PAP. Recalculé (diff) au passage en mode plein soleil. */
export function construireStyle(o: OptionsStyle): StyleSpecification {
  return {
    version: 8,
    glyphs: urlAbsolue(o.urlPolices),
    sources: {
      [SOURCE_FOND]: {
        type: "vector",
        url: `pmtiles://${urlAbsolue(o.urlTuiles)}`,
        attribution: ATTRIBUTION_FOND,
      },
      ...o.sources,
    },
    layers: [...couchesFond(o.pleinSoleil), ...o.couches],
  };
}
