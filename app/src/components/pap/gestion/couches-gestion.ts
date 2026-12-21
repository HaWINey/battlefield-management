/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.2, T5.1, chantier F) — couches propres à la carte de GESTION, ajoutées à la
 * carte MapLibre de <CartePap> par son rappel `onPrete` (le composant de la carte, chantier B, reste inchangé) :
 *  - chaleur des cognages (heatmap pondérée par le nombre de tentatives des portes chargées) ;
 *  - nos clients et nos chantiers (projets géolocalisés de l'organisation, lus par la page serveur).
 * Placées SOUS les épingles (avant la couche des groupes).
 */
import type { GeoJSONSource, Map as CarteMaplibre } from "maplibre-gl";
import type { ElementCarte } from "@/lib/pap/carte/types";

const SOUS_EPINGLES = "pap-groupes";
export const SOURCE_CHALEUR = "gestion-chaleur";
export const COUCHE_CHALEUR = "gestion-chaleur-couche";
export const SOURCE_CHANTIERS = "gestion-chantiers";
export const COUCHE_CHANTIERS = "gestion-chantiers-couche";
export const COUCHE_CHANTIERS_CONTOUR = "gestion-chantiers-contour";

export interface ChantierCarte {
  id: string;
  lat: number;
  lng: number;
  nom: string;
  /** EN_COURS / PLANIFIE / TERMINE… */
  statut: string;
}

/** Couleur d'un chantier : en cours (vert), à venir (bleu), terminé = client (doré). */
export function couleurChantier(statut: string): string {
  if (statut === "EN_COURS") return "#16a34a";
  if (statut === "PLANIFIE" || statut === "A_PLANIFIER") return "#2563eb";
  return "#d4a017";
}

const VIDE: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function avant(carte: CarteMaplibre): string | undefined {
  return carte.getLayer(SOUS_EPINGLES) ? SOUS_EPINGLES : undefined;
}

export function installerCouchesGestion(carte: CarteMaplibre) {
  if (!carte.getSource(SOURCE_CHALEUR)) carte.addSource(SOURCE_CHALEUR, { type: "geojson", data: VIDE });
  if (!carte.getLayer(COUCHE_CHALEUR)) {
    carte.addLayer(
      {
        id: COUCHE_CHALEUR,
        type: "heatmap",
        source: SOURCE_CHALEUR,
        layout: { visibility: "none" },
        paint: {
          "heatmap-weight": ["interpolate", ["linear"], ["get", "w"], 0, 0, 1, 0.4, 5, 1],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 11, 0.6, 17, 2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 11, 8, 15, 18, 18, 30],
          "heatmap-opacity": 0.7,
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(253,230,138,0)", 0.2, "#fde68a", 0.45, "#fbbf24", 0.7, "#f97316", 1, "#b91c1c"],
        },
      },
      avant(carte),
    );
  }
  if (!carte.getSource(SOURCE_CHANTIERS)) carte.addSource(SOURCE_CHANTIERS, { type: "geojson", data: VIDE });
  if (!carte.getLayer(COUCHE_CHANTIERS)) {
    carte.addLayer(
      {
        id: COUCHE_CHANTIERS_CONTOUR,
        type: "circle",
        source: SOURCE_CHANTIERS,
        layout: { visibility: "none" },
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 7, 16, 13], "circle-color": "#ffffff", "circle-opacity": 0.9 },
      },
      avant(carte),
    );
    carte.addLayer(
      {
        id: COUCHE_CHANTIERS,
        type: "circle",
        source: SOURCE_CHANTIERS,
        layout: { visibility: "none" },
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4.5, 16, 9],
          "circle-color": ["get", "c"],
          "circle-stroke-color": "#111827",
          "circle-stroke-width": 1.5,
        },
      },
      avant(carte),
    );
  }
}

/** Points de chaleur : portes déjà cognées de la zone chargée (poids = tentatives, au moins 1). */
export function chaleurDe(elements: ElementCarte[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const e of elements) {
    if ("groupe" in e) continue;
    const d = e.donnees as { tentatives?: number; derniereVisite?: string | null };
    const w = Math.max(d.tentatives ?? 0, d.derniereVisite ? 1 : 0);
    if (w > 0) features.push({ type: "Feature", geometry: { type: "Point", coordinates: [e.lng, e.lat] }, properties: { w } });
  }
  return { type: "FeatureCollection", features };
}

export function majChaleur(carte: CarteMaplibre | null, elements: ElementCarte[]) {
  (carte?.getSource(SOURCE_CHALEUR) as GeoJSONSource | undefined)?.setData(chaleurDe(elements));
}

export function majChantiers(carte: CarteMaplibre | null, chantiers: ChantierCarte[]) {
  (carte?.getSource(SOURCE_CHANTIERS) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: chantiers.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lng, c.lat] }, properties: { id: c.id, c: couleurChantier(c.statut) } })),
  });
}

export function visibilite(carte: CarteMaplibre | null, couches: string[], visible: boolean) {
  if (!carte) return;
  for (const c of couches) if (carte.getLayer(c)) carte.setLayoutProperty(c, "visibility", visible ? "visible" : "none");
}

/** Cadre la carte sur l'ensemble des territoires (au chargement) ; rien s'il n'y en a pas. */
export function cadrerSurTerritoires(carte: CarteMaplibre, polygones: { polygone: GeoJSON.Polygon }[]) {
  const coords = polygones.flatMap((p) => p.polygone.coordinates[0] ?? []);
  if (!coords.length) return;
  const xs = coords.map((c) => c[0]);
  const ys = coords.map((c) => c[1]);
  carte.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 40, maxZoom: 15.5, duration: 0 });
}
