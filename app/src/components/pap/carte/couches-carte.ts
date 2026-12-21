/**
 * Porte-à-porte, carte : sources et couches MapLibre de la carte PAP, par-dessus le fond (plan 18, ticket T1.5, chantier B).
 *
 * Tout est en couches GeoJSON (circle + symbol), jamais en marqueurs DOM : 5 000 épingles restent fluides
 * (un seul tampon WebGL, aucun nœud DOM par épingle). Les tailles grossissent en mode plein soleil.
 */
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

export const S = {
  points: "pap-points",
  selection: "pap-selection",
  territoires: "pap-territoires",
  territoiresNoms: "pap-territoires-noms",
  moi: "pap-moi",
  equipe: "pap-equipe",
  dessin: "pap-dessin",
  trace: "pap-dessin-trace",
} as const;

export const C = {
  territoiresFond: "pap-territoires-fond",
  territoiresContour: "pap-territoires-contour",
  territoiresNoms: "pap-territoires-noms-texte",
  precision: "pap-moi-precision",
  precisionContour: "pap-moi-precision-contour",
  groupes: "pap-groupes",
  groupesN: "pap-groupes-n",
  points: "pap-points-cercles",
  pictos: "pap-points-pictos",
  selection: "pap-selection-anneau",
  equipe: "pap-equipe-cercles",
  equipeInitiales: "pap-equipe-initiales",
  moi: "pap-moi-point",
  dessinFond: "pap-dessin-fond",
  dessinLigne: "pap-dessin-ligne",
  dessinTrace: "pap-dessin-trace-ligne",
  dessinSommets: "pap-dessin-sommets",
} as const;

const VIDE: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const POLICE = ["Noto Sans Medium"];

export function sourcesPap(): StyleSpecification["sources"] {
  const geo = () => ({ type: "geojson" as const, data: VIDE });
  return {
    [S.territoires]: geo(),
    [S.territoiresNoms]: geo(),
    [S.moi]: geo(),
    [S.points]: { type: "geojson", data: VIDE, buffer: 32, tolerance: 0.5 },
    [S.selection]: geo(),
    [S.equipe]: geo(),
    [S.dessin]: geo(),
    [S.trace]: geo(),
  };
}

/** Rayon des épingles selon le zoom (× 1,5 en plein soleil). */
function rayon(pleinSoleil: boolean, plus = 0) {
  const k = pleinSoleil ? 1.5 : 1;
  return ["interpolate", ["linear"], ["zoom"], 11, 3 * k + plus, 14, 5.5 * k + plus, 16, 8 * k + plus, 19, 12 * k + plus];
}

export function couchesPap(pleinSoleil: boolean): LayerSpecification[] {
  const ps = pleinSoleil;
  return [
    // Territoires
    { id: C.territoiresFond, type: "fill", source: S.territoires, paint: { "fill-color": ["get", "couleur"], "fill-opacity": ps ? 0.1 : 0.12 } },
    {
      id: C.territoiresContour,
      type: "line",
      source: S.territoires,
      layout: { "line-join": "round" },
      paint: { "line-color": ["get", "couleur"], "line-width": ps ? 4 : 2.5, "line-opacity": 0.9 },
    },
    // Précision de ma position (sous les épingles)
    { id: C.precision, type: "fill", source: S.moi, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#2563eb", "fill-opacity": 0.12 } },
    {
      id: C.precisionContour,
      type: "line",
      source: S.moi,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "line-color": "#2563eb", "line-width": 1, "line-opacity": 0.5 },
    },
    // Groupes (bulles avec compte)
    {
      id: C.groupes,
      type: "circle",
      source: S.points,
      filter: ["==", ["get", "g"], 1],
      paint: {
        "circle-color": ps ? "#000000" : "#1f2937",
        "circle-opacity": ps ? 1 : 0.88,
        "circle-radius": ["step", ["get", "n"], ps ? 17 : 14, 50, ps ? 21 : 17, 500, ps ? 26 : 21, 5000, ps ? 31 : 25],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ps ? 3.5 : 2.5,
      },
    },
    {
      id: C.groupesN,
      type: "symbol",
      source: S.points,
      filter: ["==", ["get", "g"], 1],
      layout: {
        "text-field": ["get", "t"],
        "text-font": POLICE,
        "text-size": ps ? 15 : 13,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": "#ffffff" },
    },
    // Épingles
    {
      id: C.points,
      type: "circle",
      source: S.points,
      filter: ["!=", ["get", "g"], 1],
      paint: {
        "circle-color": ["get", "c"],
        "circle-radius": rayon(ps) as never,
        "circle-stroke-color": ["get", "k"],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 12, ps ? 1.5 : 0.75, 16, ps ? 3 : 1.5],
        "circle-pitch-alignment": "map",
      },
    },
    {
      id: C.pictos,
      type: "symbol",
      source: S.points,
      minzoom: 14.5,
      filter: ["all", ["!=", ["get", "g"], 1], ["has", "pk"]],
      layout: {
        "icon-image": ["concat", "picto:", ["get", "pk"]],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 14.5, ps ? 0.75 : 0.6, 18, ps ? 1.1 : 0.9],
        "icon-offset": [14, -14],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
    // Épingle choisie
    {
      id: C.selection,
      type: "circle",
      source: S.selection,
      paint: {
        "circle-color": "rgba(0,0,0,0)",
        "circle-radius": rayon(ps, 6) as never,
        "circle-stroke-color": ps ? "#000000" : "#111827",
        "circle-stroke-width": ps ? 4 : 3,
      },
    },
    // Équipe (pastilles avec initiales)
    {
      id: C.equipe,
      type: "circle",
      source: S.equipe,
      paint: {
        "circle-color": "#7c3aed",
        "circle-radius": ps ? 16 : 13,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ps ? 3 : 2,
        "circle-opacity": ["case", ["==", ["get", "vieux"], 1], 0.45, 1],
        "circle-stroke-opacity": ["case", ["==", ["get", "vieux"], 1], 0.45, 1],
      },
    },
    {
      id: C.equipeInitiales,
      type: "symbol",
      source: S.equipe,
      layout: {
        "text-field": ["get", "ini"],
        "text-font": POLICE,
        "text-size": ps ? 14 : 12,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": "#ffffff", "text-opacity": ["case", ["==", ["get", "vieux"], 1], 0.6, 1] },
    },
    // Ma position (point bleu)
    {
      id: C.moi,
      type: "circle",
      source: S.moi,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": "#2563eb",
        "circle-radius": ps ? 10 : 8,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ps ? 4 : 3,
      },
    },
    // Noms des territoires (au-dessus des épingles, sous le dessin)
    {
      id: C.territoiresNoms,
      type: "symbol",
      source: S.territoiresNoms,
      layout: {
        "text-field": ["get", "nom"],
        "text-font": POLICE,
        "text-size": ps ? 16 : 14,
        "text-max-width": 10,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": ps ? "#000000" : ["get", "couleur"],
        "text-halo-color": "#ffffff",
        "text-halo-width": ps ? 2.5 : 2,
      },
    },
    // Dessin d'un territoire
    { id: C.dessinFond, type: "fill", source: S.dessin, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#f97316", "fill-opacity": 0.18 } },
    {
      id: C.dessinLigne,
      type: "line",
      source: S.dessin,
      filter: ["any", ["==", ["geometry-type"], "Polygon"], ["==", ["geometry-type"], "LineString"]],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ea580c", "line-width": ps ? 4 : 3, "line-dasharray": [2, 1.5] },
    },
    {
      id: C.dessinTrace,
      type: "line",
      source: S.trace,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#ea580c", "line-width": ps ? 5 : 4, "line-opacity": 0.8 },
    },
    {
      id: C.dessinSommets,
      type: "circle",
      source: S.dessin,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-color": ["case", ["==", ["get", "premier"], 1], "#ea580c", "#ffffff"],
        "circle-radius": ps ? 10 : 8,
        "circle-stroke-color": "#ea580c",
        "circle-stroke-width": 3,
      },
    },
  ] as LayerSpecification[];
}
