"use client";
/**
 * Porte-à-porte : composant carte <CartePap> (plan 18, sections 4 et 9, ticket T1.5 ; dessin des territoires T3.1 ;
 * chantier B, interface « B → E et F » de docs/plan/18-porte-a-porte-contrats.md).
 *
 * À charger SANS rendu serveur (MapLibre a besoin de window et de WebGL) :
 *   import { CartePapDynamique } from "@/components/pap/carte/carte-pap-dynamique";
 *
 * - Fond : MapLibre + protocole pmtiles, tuiles et polices servies par le CRM (/api/pap/tuiles/…), étiquettes en français.
 * - Épingles, groupes, territoires, équipe, ma position, dessin : couches GeoJSON (circle + symbol), jamais de
 *   marqueurs DOM. `sourcePoints` est appelée à chaque fin de déplacement (anti-rebond 250 ms) ; la requête
 *   précédente est annulée (AbortSignal, 3e argument).
 * - Toucher une épingle = onPoint ; toucher un groupe = zoom ; appui long 500 ms (doigt ou souris) = onAppuiLong.
 * - Dessin : toucher pour poser des sommets, glisser pour tracer à main levée (simplifié), sommets déplaçables,
 *   deux doigts pour déplacer la carte ; boutons Retirer le dernier / Annuler / Terminer.
 * - iPhone : pas de zoom de page (touch-action: none), pas de bulle d'appui long iOS, zones sûres respectées.
 *
 * Fonctions passées en props (`sourcePoints`, `couleur`, `pictogramme`, rappels) : on garde toujours la dernière
 * version ; `couleur` et `pictogramme` déclenchent un recoloriage quand leur identité change, donc les mémoriser
 * (useCallback) dans la page appelante.
 */
import maplibregl, { type GeoJSONSource, type Map as CarteMaplibre } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { contourEpingle } from "@/lib/pap/carte/couleurs";
import {
  cerclePrecision,
  degresParPixel,
  fermerPolygone,
  initiales,
  pointEtiquette,
  simplifierTrace,
  sommetsDe,
  type Position,
} from "@/lib/pap/carte/geometrie";
import {
  estGroupe,
  type ElementCarte,
  type MaPositionCarte,
  type MembreEquipeCarte,
  type PointCarte,
  type PolygoneCarte,
  type ZoneCarte,
} from "@/lib/pap/carte/types";
import { C, couchesPap, S, sourcesPap } from "./couches-carte";
import { construireStyle } from "./style-carte";

export type { ElementCarte, GroupeCarte, PointCarte, PolygoneCarte, ZoneCarte } from "@/lib/pap/carte/types";

export interface DessinCarte {
  actif: boolean;
  onFini: (poly: GeoJSON.Polygon) => void;
  /** Bouton « Annuler » (le dessin est effacé). */
  onAnnule?: () => void;
  /** Polygone de départ (modifier un territoire existant : ses sommets deviennent déplaçables). */
  initial?: GeoJSON.Polygon | null;
}

export interface CartePapProps {
  /** Centre initial [lng, lat] (défaut : Québec). */
  centre?: [number, number];
  /** Zoom initial (défaut 13). */
  zoom?: number;
  /** Épingles de la zone visible. Appelée à chaque déplacement (anti-rebond 250 ms) ; `signal` annule l'appel précédent. */
  sourcePoints: (zone: ZoneCarte, zoom: number, signal: AbortSignal) => Promise<ElementCarte[]>;
  /** Couleur d'une épingle (« #rrggbb »). */
  couleur: (p: PointCarte) => string;
  /** Pictogramme superposé (un caractère ou un mot court : « ✉ », « $ », « RDV »), ou null. */
  pictogramme?: (p: PointCarte) => string | null;
  onPoint?: (p: PointCarte) => void;
  onAppuiLong?: (lat: number, lng: number) => void;
  polygones?: PolygoneCarte[];
  dessin?: DessinCarte;
  maPosition?: MaPositionCarte | null;
  equipe?: MembreEquipeCarte[];
  modePleinSoleil?: boolean;
  /** Id de l'épingle mise en évidence (fiche ouverte), ou null. */
  selection?: string | null;
  /** Changer cette valeur relance `sourcePoints` sans déplacer la carte (après un cognage, toutes les 15 s…). */
  rafraichir?: number;
  /** Erreur de `sourcePoints` (autre qu'une annulation). */
  onErreur?: (e: unknown) => void;
  /** Appelée une fois la carte prête (accès direct à MapLibre : flyTo, fitBounds…). */
  onPrete?: (carte: CarteMaplibre) => void;
  /** Défaut /api/pap/tuiles/region.pmtiles */
  urlTuiles?: string;
  /** Défaut /api/pap/tuiles/polices/{fontstack}/{range}.pbf */
  urlPolices?: string;
  className?: string;
  style?: CSSProperties;
}

const CENTRE_QUEBEC: [number, number] = [-71.2575, 46.8139];
/** Région couverte par les tuiles, avec une marge (on ne laisse pas glisser vers une carte vide). */
const LIMITES: [[number, number], [number, number]] = [[-72.25, 46.3], [-70.35, 47.45]];
const ATTRIBUTION_ADRESSES = "Adresses : RQA, MRNF (CC-BY 4.0)";
const DELAI_APPUI_LONG = 500;
const TOLERANCE_APPUI_PX = 10;
const DEPLACEMENT_TRACE_PX = 8;
const MINUTES_POSITION_VIEILLE = 10;

let protocoleInstalle = false;
function installerProtocole() {
  if (protocoleInstalle) return;
  const p = new Protocol();
  maplibregl.addProtocol("pmtiles", p.tile);
  protocoleInstalle = true;
}

const VIDE: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function sourceDe(carte: CarteMaplibre | null, id: string): GeoJSONSource | undefined {
  return carte?.getSource(id) as GeoJSONSource | undefined;
}

function texteCompte(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(".", ",")} k`;
  return `${Math.round(n / 1000)} k`;
}

/** Image d'un pictogramme (pastille blanche cerclée, texte noir), dessinée à la demande. */
function imagePicto(texte: string, ratio: number): { width: number; height: number; data: Uint8ClampedArray } | null {
  const taille = 26;
  const largeur = Math.max(taille, 10 + texte.length * 9);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(largeur * ratio);
  canvas.height = Math.ceil(taille * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(ratio, ratio);
  const r = taille / 2 - 1.5;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (largeur === taille) ctx.arc(taille / 2, taille / 2, r, 0, Math.PI * 2);
  else ctx.roundRect(1.5, 1.5, largeur - 3, taille - 3, r);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#111827";
  ctx.font = `700 ${texte.length > 1 ? 11 : 14}px -apple-system, system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(texte, largeur / 2, taille / 2 + 0.5);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: img.width, height: img.height, data: img.data };
}

export function CartePap(props: CartePapProps) {
  const {
    centre,
    zoom,
    polygones,
    dessin,
    maPosition,
    equipe,
    modePleinSoleil = false,
    selection = null,
    rafraichir,
    urlTuiles = "/api/pap/tuiles/region.pmtiles",
    urlPolices = "/api/pap/tuiles/polices/{fontstack}/{range}.pbf",
    className,
    style,
  } = props;

  const conteneur = useRef<HTMLDivElement>(null);
  const carteRef = useRef<CarteMaplibre | null>(null);
  const [prete, setPrete] = useState(false);

  // Dernières versions des props fonctions (pas de recréation de la carte).
  const rappels = useRef(props);
  rappels.current = props;

  // Données courantes (réappliquées après un changement de style).
  const elements = useRef<ElementCarte[]>([]);
  const pointsParId = useRef(new Map<string, PointCarte>());
  const soleil = useRef(modePleinSoleil);
  soleil.current = modePleinSoleil;

  // ───────── Construction des GeoJSON ─────────
  const fcPoints = useCallback((): GeoJSON.FeatureCollection => {
    const { couleur, pictogramme } = rappels.current;
    const features: GeoJSON.Feature[] = [];
    const parId = new Map<string, PointCarte>();
    for (const e of elements.current) {
      if (estGroupe(e)) {
        features.push({ type: "Feature", geometry: { type: "Point", coordinates: [e.lng, e.lat] }, properties: { g: 1, n: e.n, t: texteCompte(e.n) } });
        continue;
      }
      parId.set(e.id, e);
      let c = "#9ca3af";
      try {
        c = couleur(e) || c;
      } catch {
        /* couleur illisible : gris */
      }
      const pk = pictogramme ? pictogramme(e) : null;
      const proprietes: Record<string, unknown> = { id: e.id, c, k: contourEpingle(c, soleil.current) };
      if (pk) proprietes.pk = pk;
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: [e.lng, e.lat] }, properties: proprietes });
    }
    pointsParId.current = parId;
    return { type: "FeatureCollection", features };
  }, []);

  const appliquerPoints = useCallback(() => {
    sourceDe(carteRef.current, S.points)?.setData(fcPoints());
  }, [fcPoints]);

  // ───────── Dessin (état local) ─────────
  const [sommets, setSommets] = useState<Position[]>([]);
  const sommetsRef = useRef<Position[]>([]);
  sommetsRef.current = sommets;
  const traceRef = useRef<Position[]>([]);
  const dessinActif = !!dessin?.actif;
  const dessinActifRef = useRef(dessinActif);
  dessinActifRef.current = dessinActif;

  const fcDessin = useCallback((s: Position[]): GeoJSON.FeatureCollection => {
    const features: GeoJSON.Feature[] = [];
    const poly = fermerPolygone(s);
    if (poly) features.push({ type: "Feature", geometry: poly, properties: {} });
    else if (s.length === 2) features.push({ type: "Feature", geometry: { type: "LineString", coordinates: s }, properties: {} });
    s.forEach((p, i) => features.push({ type: "Feature", geometry: { type: "Point", coordinates: p }, properties: { premier: i === 0 ? 1 : 0, i } }));
    return { type: "FeatureCollection", features };
  }, []);

  // ───────── Rendu des autres sources ─────────
  const appliquerTerritoires = useCallback(() => {
    const liste = rappels.current.polygones ?? [];
    sourceDe(carteRef.current, S.territoires)?.setData({
      type: "FeatureCollection",
      features: liste.map((t) => ({ type: "Feature", geometry: t.polygone, properties: { id: t.id, nom: t.nom, couleur: t.couleur } })),
    });
    const noms: GeoJSON.Feature[] = [];
    for (const t of liste) {
      const p = pointEtiquette(t.polygone);
      if (p) noms.push({ type: "Feature", geometry: { type: "Point", coordinates: p }, properties: { nom: t.nom, couleur: t.couleur } });
    }
    sourceDe(carteRef.current, S.territoiresNoms)?.setData({ type: "FeatureCollection", features: noms });
  }, []);

  const appliquerMoi = useCallback(() => {
    const m = rappels.current.maPosition;
    if (!m) return void sourceDe(carteRef.current, S.moi)?.setData(VIDE);
    sourceDe(carteRef.current, S.moi)?.setData({
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: cerclePrecision(m.lat, m.lng, m.precisionM), properties: {} },
        { type: "Feature", geometry: { type: "Point", coordinates: [m.lng, m.lat] }, properties: {} },
      ],
    });
  }, []);

  const appliquerEquipe = useCallback(() => {
    const maintenant = Date.now();
    sourceDe(carteRef.current, S.equipe)?.setData({
      type: "FeatureCollection",
      features: (rappels.current.equipe ?? []).map((m) => {
        const at = new Date(m.at).getTime();
        const vieux = Number.isFinite(at) && maintenant - at > MINUTES_POSITION_VIEILLE * 60_000 ? 1 : 0;
        return { type: "Feature", geometry: { type: "Point", coordinates: [m.lng, m.lat] }, properties: { id: m.id, ini: initiales(m.nom), vieux } };
      }),
    });
  }, []);

  const appliquerSelection = useCallback(() => {
    const id = rappels.current.selection;
    const p = id ? pointsParId.current.get(id) : undefined;
    sourceDe(carteRef.current, S.selection)?.setData(
      p ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] }, properties: {} }] } : VIDE,
    );
  }, []);

  const appliquerDessin = useCallback(() => {
    sourceDe(carteRef.current, S.dessin)?.setData(dessinActifRef.current ? fcDessin(sommetsRef.current) : VIDE);
    sourceDe(carteRef.current, S.trace)?.setData(
      traceRef.current.length > 1
        ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "LineString", coordinates: traceRef.current }, properties: {} }] }
        : VIDE,
    );
  }, [fcDessin]);

  const appliquerTout = useCallback(() => {
    appliquerPoints();
    appliquerTerritoires();
    appliquerMoi();
    appliquerEquipe();
    appliquerSelection();
    appliquerDessin();
  }, [appliquerPoints, appliquerTerritoires, appliquerMoi, appliquerEquipe, appliquerSelection, appliquerDessin]);

  // ───────── Chargement des épingles ─────────
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controleur = useRef<AbortController | null>(null);

  const charger = useCallback(
    (delai = 250) => {
      if (minuterie.current) clearTimeout(minuterie.current);
      minuterie.current = setTimeout(async () => {
        const carte = carteRef.current;
        if (!carte) return;
        controleur.current?.abort();
        const ctrl = new AbortController();
        controleur.current = ctrl;
        const b = carte.getBounds();
        const zone: ZoneCarte = { minLat: b.getSouth(), minLng: b.getWest(), maxLat: b.getNorth(), maxLng: b.getEast() };
        try {
          const r = await rappels.current.sourcePoints(zone, carte.getZoom(), ctrl.signal);
          if (ctrl.signal.aborted) return;
          elements.current = Array.isArray(r) ? r : [];
          appliquerPoints();
          appliquerSelection();
        } catch (e) {
          if (ctrl.signal.aborted || (e as { name?: string })?.name === "AbortError") return;
          rappels.current.onErreur?.(e);
        }
      }, delai);
    },
    [appliquerPoints, appliquerSelection],
  );

  // ───────── Création de la carte (une seule fois) ─────────
  useEffect(() => {
    if (!conteneur.current) return;
    installerProtocole();
    const carte = new maplibregl.Map({
      container: conteneur.current,
      style: construireStyle({ urlTuiles, urlPolices, pleinSoleil: soleil.current, sources: sourcesPap(), couches: couchesPap(soleil.current) }),
      center: centre ?? CENTRE_QUEBEC,
      zoom: zoom ?? 13,
      minZoom: 8,
      maxZoom: 19,
      maxBounds: LIMITES,
      attributionControl: { compact: true, customAttribution: ATTRIBUTION_ADRESSES },
      pixelRatio: Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2),
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      fadeDuration: 0,
      cooperativeGestures: false,
    });
    carte.touchZoomRotate.disableRotation();
    carte.keyboard.disableRotation();
    carteRef.current = carte;

    carte.on("styleimagemissing", (e: { id: string }) => {
      if (!e.id.startsWith("picto:") || carte.hasImage(e.id)) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const img = imagePicto(e.id.slice(6), ratio);
      if (img) carte.addImage(e.id, img, { pixelRatio: ratio });
    });

    carte.on("load", () => {
      setPrete(true);
      appliquerTout();
      charger(0);
      rappels.current.onPrete?.(carte);
    });
    carte.on("moveend", () => charger());
    // Toucher : groupe → zoom ; épingle → onPoint. Zone de toucher élargie (doigt).
    let ignorerClic = false;
    carte.on("click", (e) => {
      if (ignorerClic || dessinActifRef.current) return;
      const pad = 14;
      const { x, y } = e.point;
      const touches = carte.queryRenderedFeatures(
        [
          [x - pad, y - pad],
          [x + pad, y + pad],
        ],
        { layers: [C.groupes, C.points] },
      );
      if (!touches.length) return;
      let meilleur = touches[0];
      let dMin = Infinity;
      for (const f of touches) {
        const g = f.geometry as GeoJSON.Point;
        const p = carte.project(g.coordinates as [number, number]);
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < dMin) {
          dMin = d;
          meilleur = f;
        }
      }
      const coord = (meilleur.geometry as GeoJSON.Point).coordinates as [number, number];
      if (meilleur.properties?.g === 1) {
        carte.easeTo({ center: coord, zoom: Math.min(carte.getZoom() + 2, 18), duration: 350 });
        return;
      }
      const p = pointsParId.current.get(String(meilleur.properties?.id));
      if (p) rappels.current.onPoint?.(p);
    });

    // Appui long (500 ms), doigt ou souris.
    let appui: ReturnType<typeof setTimeout> | null = null;
    let depart: { x: number; y: number } | null = null;
    const annulerAppui = () => {
      if (appui) clearTimeout(appui);
      appui = null;
      depart = null;
    };
    const demarrerAppui = (x: number, y: number, lngLat: maplibregl.LngLat) => {
      annulerAppui();
      if (dessinActifRef.current || !rappels.current.onAppuiLong) return;
      depart = { x, y };
      appui = setTimeout(() => {
        appui = null;
        depart = null;
        ignorerClic = true;
        setTimeout(() => (ignorerClic = false), 450);
        rappels.current.onAppuiLong?.(lngLat.lat, lngLat.lng);
      }, DELAI_APPUI_LONG);
    };
    const bouge = (e: { point: { x: number; y: number } }) => {
      if (depart && Math.hypot(e.point.x - depart.x, e.point.y - depart.y) > TOLERANCE_APPUI_PX) annulerAppui();
    };
    carte.on("touchstart", (e) => {
      if (e.originalEvent.touches.length !== 1) return annulerAppui();
      demarrerAppui(e.point.x, e.point.y, e.lngLat);
    });
    carte.on("mousedown", (e) => {
      if (e.originalEvent.button !== 0) return;
      demarrerAppui(e.point.x, e.point.y, e.lngLat);
    });
    carte.on("touchmove", bouge);
    carte.on("mousemove", bouge);
    for (const ev of ["touchend", "touchcancel", "mouseup", "zoomstart", "dragstart"] as const) carte.on(ev, annulerAppui);
    const sansMenu = (ev: Event) => ev.preventDefault();
    carte.getCanvasContainer().addEventListener("contextmenu", sansMenu);

    return () => {
      annulerAppui();
      if (minuterie.current) clearTimeout(minuterie.current);
      controleur.current?.abort();
      carte.getCanvasContainer().removeEventListener("contextmenu", sansMenu);
      carte.remove();
      carteRef.current = null;
      setPrete(false);
    };
    // La carte est créée une seule fois ; les props suivantes sont appliquées par les effets ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ───────── Mode plein soleil : nouveau style (diff), puis données réappliquées ─────────
  const premierSoleil = useRef(true);
  useEffect(() => {
    const carte = carteRef.current;
    if (!carte || !prete) return;
    if (premierSoleil.current) {
      premierSoleil.current = false;
      return;
    }
    carte.setStyle(
      construireStyle({ urlTuiles, urlPolices, pleinSoleil: modePleinSoleil, sources: sourcesPap(), couches: couchesPap(modePleinSoleil) }),
      { diff: true },
    );
    appliquerTout();
    carte.once("styledata", appliquerTout);
  }, [modePleinSoleil, prete, urlTuiles, urlPolices, appliquerTout]);

  // ───────── Props → sources ─────────
  useEffect(() => {
    if (prete) appliquerPoints();
  }, [prete, props.couleur, props.pictogramme, appliquerPoints]);
  useEffect(() => {
    if (prete) appliquerTerritoires();
  }, [prete, polygones, appliquerTerritoires]);
  useEffect(() => {
    if (prete) appliquerMoi();
  }, [prete, maPosition, appliquerMoi]);
  useEffect(() => {
    if (!prete) return;
    appliquerEquipe();
    const t = setInterval(appliquerEquipe, 60_000); // estompe les positions vieillies
    return () => clearInterval(t);
  }, [prete, equipe, appliquerEquipe]);
  useEffect(() => {
    if (prete) appliquerSelection();
  }, [prete, selection, appliquerSelection]);
  const premierRafraichir = useRef(true);
  useEffect(() => {
    if (premierRafraichir.current) {
      premierRafraichir.current = false;
      return;
    }
    if (prete) charger(0);
  }, [rafraichir, prete, charger]);

  // ───────── Dessin : activation, gestes ─────────
  useEffect(() => {
    const carte = carteRef.current;
    if (!carte || !prete) return;
    if (dessinActif) {
      setSommets(sommetsDe(dessin?.initial));
      carte.dragPan.disable();
      carte.doubleClickZoom.disable();
      carte.boxZoom.disable();
    } else {
      setSommets([]);
      traceRef.current = [];
      carte.dragPan.enable();
      carte.doubleClickZoom.enable();
      carte.boxZoom.enable();
    }
    // `initial` n'est lu qu'à l'activation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dessinActif, prete]);

  useEffect(() => {
    if (prete) appliquerDessin();
  }, [prete, sommets, dessinActif, appliquerDessin]);

  useEffect(() => {
    const carte = carteRef.current;
    if (!carte || !prete || !dessinActif) return;
    const cible = carte.getCanvasContainer();
    const actifs = new Set<number>();
    type Geste = { mode: "attente" | "trace" | "deplacer"; id: number; x0: number; y0: number; i?: number; dernier?: { x: number; y: number } } | null;
    let geste: Geste = null;

    const local = (ev: PointerEvent) => {
      const r = cible.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    const versPos = (x: number, y: number): Position => {
      const l = carte.unproject([x, y]);
      return [l.lng, l.lat];
    };
    const abandonner = () => {
      geste = null;
      if (traceRef.current.length) {
        traceRef.current = [];
        appliquerDessin();
      }
    };

    const bas = (ev: PointerEvent) => {
      actifs.add(ev.pointerId);
      if (actifs.size > 1) return abandonner(); // deux doigts : la carte se déplace
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      const { x, y } = local(ev);
      const rayon = ev.pointerType === "mouse" ? 12 : 24;
      let iProche = -1;
      let dProche = rayon;
      sommetsRef.current.forEach((s, i) => {
        const p = carte.project(s);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= dProche) {
          dProche = d;
          iProche = i;
        }
      });
      geste = iProche >= 0 ? { mode: "deplacer", id: ev.pointerId, x0: x, y0: y, i: iProche } : { mode: "attente", id: ev.pointerId, x0: x, y0: y };
      try {
        cible.setPointerCapture(ev.pointerId);
      } catch {
        /* capture impossible : sans conséquence */
      }
    };

    const bouge = (ev: PointerEvent) => {
      if (!geste || ev.pointerId !== geste.id || actifs.size > 1) return;
      const { x, y } = local(ev);
      if (geste.mode === "deplacer" && geste.i !== undefined) {
        const i = geste.i;
        const pos = versPos(x, y);
        setSommets((s) => s.map((p, j) => (j === i ? pos : p)));
        return;
      }
      if (geste.mode === "attente" && Math.hypot(x - geste.x0, y - geste.y0) > DEPLACEMENT_TRACE_PX) {
        geste = { ...geste, mode: "trace", dernier: { x, y } };
        traceRef.current = [versPos(geste.x0, geste.y0), versPos(x, y)];
        appliquerDessin();
        return;
      }
      if (geste.mode === "trace" && geste.dernier && Math.hypot(x - geste.dernier.x, y - geste.dernier.y) >= 3) {
        geste.dernier = { x, y };
        traceRef.current = [...traceRef.current, versPos(x, y)];
        appliquerDessin();
      }
    };

    const haut = (ev: PointerEvent) => {
      actifs.delete(ev.pointerId);
      if (!geste || ev.pointerId !== geste.id) return;
      const g = geste;
      geste = null;
      if (g.mode === "attente") {
        const pos = versPos(g.x0, g.y0);
        setSommets((s) => [...s, pos]);
      } else if (g.mode === "trace") {
        const simplifie = simplifierTrace(traceRef.current, degresParPixel(carte.getZoom()) * 4);
        traceRef.current = [];
        setSommets((s) => [...s, ...simplifie]);
        appliquerDessin();
      }
    };
    const annule = (ev: PointerEvent) => {
      actifs.delete(ev.pointerId);
      abandonner();
    };

    cible.addEventListener("pointerdown", bas);
    cible.addEventListener("pointermove", bouge);
    cible.addEventListener("pointerup", haut);
    cible.addEventListener("pointercancel", annule);
    return () => {
      cible.removeEventListener("pointerdown", bas);
      cible.removeEventListener("pointermove", bouge);
      cible.removeEventListener("pointerup", haut);
      cible.removeEventListener("pointercancel", annule);
    };
  }, [prete, dessinActif, appliquerDessin]);

  const polygoneDessine = useMemo(() => fermerPolygone(sommets), [sommets]);

  const terminer = () => {
    if (polygoneDessine) dessin?.onFini(polygoneDessine);
  };
  const annulerDessin = () => {
    setSommets([]);
    traceRef.current = [];
    dessin?.onAnnule?.();
  };

  return (
    <div
      className={`carte-pap ${modePleinSoleil ? "carte-pap--soleil" : ""} ${className ?? ""}`}
      style={{ position: "relative", width: "100%", height: "100%", minHeight: 240, ...style }}
    >
      <style>{CSS_CARTE}</style>
      <div ref={conteneur} className="carte-pap__carte" aria-label="Carte du porte-à-porte" role="region" />
      {dessinActif && (
        <div className="carte-pap__dessin" role="toolbar" aria-label="Dessin du territoire">
          <p className="carte-pap__aide">
            {sommets.length < 3
              ? "Touchez pour poser des points ou glissez pour tracer. Deux doigts pour déplacer la carte."
              : "Glissez un point pour le déplacer. Touchez pour en ajouter."}
          </p>
          <div className="carte-pap__boutons">
            <button type="button" onClick={() => setSommets((s) => s.slice(0, -1))} disabled={sommets.length === 0}>
              Retirer le dernier
            </button>
            <button type="button" onClick={annulerDessin}>
              Annuler
            </button>
            <button type="button" className="carte-pap__principal" onClick={terminer} disabled={!polygoneDessine}>
              Terminer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default CartePap;

/** Styles propres à la carte (préfixe carte-pap) : gestes, zones sûres iOS, barre de dessin, attribution. */
const CSS_CARTE = `
.carte-pap { overflow: hidden; -webkit-tap-highlight-color: transparent; overscroll-behavior: none; }
.carte-pap__carte { position: absolute; inset: 0; touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
.carte-pap .maplibregl-canvas { touch-action: none; outline: none; }
.carte-pap .maplibregl-ctrl-bottom-right { padding-right: env(safe-area-inset-right); padding-bottom: env(safe-area-inset-bottom); }
.carte-pap .maplibregl-ctrl-bottom-left { padding-left: env(safe-area-inset-left); padding-bottom: env(safe-area-inset-bottom); }
.carte-pap .maplibregl-ctrl-top-right { padding-right: env(safe-area-inset-right); padding-top: env(safe-area-inset-top); }
.carte-pap .maplibregl-ctrl-attrib { font-size: 11px; }
.carte-pap--soleil .maplibregl-ctrl-attrib { background: #fff; color: #000; }
.carte-pap__dessin {
  position: absolute; left: 50%; transform: translateX(-50%);
  bottom: calc(env(safe-area-inset-bottom) + 28px);
  width: min(560px, calc(100% - 24px - env(safe-area-inset-left) - env(safe-area-inset-right)));
  background: rgba(255,255,255,.97); color: #111827; border-radius: 16px; padding: 10px 12px 12px;
  box-shadow: 0 6px 24px rgba(0,0,0,.18); font: 16px/1.35 -apple-system, system-ui, "Segoe UI", sans-serif; z-index: 2;
}
.carte-pap--soleil .carte-pap__dessin { background: #fff; border: 2px solid #000; }
.carte-pap__aide { margin: 0 0 8px; font-size: 14px; color: #374151; text-align: center; }
.carte-pap--soleil .carte-pap__aide { color: #000; font-weight: 600; }
.carte-pap__boutons { display: flex; gap: 8px; }
.carte-pap__boutons button {
  flex: 1 1 0; min-height: 48px; padding: 0 10px; border-radius: 12px; border: 1px solid #d1d5db; background: #fff;
  color: #111827; font: 600 16px/1 -apple-system, system-ui, "Segoe UI", sans-serif; touch-action: manipulation;
}
.carte-pap__boutons button:disabled { opacity: .45; }
.carte-pap__boutons .carte-pap__principal { background: #ea580c; border-color: #ea580c; color: #fff; }
.carte-pap--soleil .carte-pap__boutons button { border: 2px solid #000; }
`;
