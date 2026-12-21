/**
 * Porte-à-porte, carte : page de démonstration HORS APPLICATION (plan 18, ticket T1.5, chantier B).
 * Sert à vérifier <CartePap> (iPhone / iPad, Playwright WebKit) et à mesurer la fluidité avec 5 000 épingles.
 * Jamais livrée en prod : construite par build.mjs, servie par serveur.mjs.
 */
import { useCallback, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Map as CarteMaplibre } from "maplibre-gl";
import { CartePap } from "@/components/pap/carte/carte-pap";
import { couleurTentatives } from "@/lib/pap/carte/couleurs";
import { regrouper } from "@/lib/pap/carte/regroupement";
import type { ElementCarte, PointCarte, PolygoneCarte, ZoneCarte } from "@/lib/pap/carte/types";

const params = new URLSearchParams(location.search);
const N = Number(params.get("n") ?? 5000);

// Points synthétiques : Charlesbourg (≈ 46,86 N, -71,27 O), pseudo-aléatoire reproductible.
let graine = 42;
const alea = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
const STATUTS = [
  { s: "neutre", c: "#ffffff" },
  { s: "pasla", c: "#9ca3af" },
  { s: "pasinteresse", c: "#dc2626" },
  { s: "revenir", c: "#f97316" },
  { s: "rdv", c: "#16a34a" },
  { s: "vendu", c: "#16a34a" },
  { s: "nepascogner", c: "#111827" },
  { s: "client", c: "#d4a017" },
];
const POINTS: PointCarte[] = Array.from({ length: N }, (_, i) => {
  const st = STATUTS[Math.floor(alea() ** 1.7 * STATUTS.length)];
  return {
    id: `p${i}`,
    lat: 46.845 + alea() * 0.04,
    lng: -71.31 + alea() * 0.07,
    donnees: { statut: st.s, base: st.c, tentatives: 1 + Math.floor(alea() * 3), accroche: alea() < 0.1 },
  };
});

const TERRITOIRES: PolygoneCarte[] = [
  {
    id: "t1",
    nom: "Charlesbourg Ouest",
    couleur: "#2563eb",
    polygone: { type: "Polygon", coordinates: [[[-71.305, 46.848], [-71.275, 46.848], [-71.275, 46.875], [-71.305, 46.875], [-71.305, 46.848]]] },
  },
  {
    id: "t2",
    nom: "Charlesbourg Est",
    couleur: "#9333ea",
    polygone: { type: "Polygon", coordinates: [[[-71.272, 46.85], [-71.245, 46.852], [-71.243, 46.882], [-71.27, 46.88], [-71.272, 46.85]]] },
  },
];

const mesures: { fps: number[] } = { fps: [] };
declare global {
  interface Window {
    __carte?: CarteMaplibre;
    __mesurer?: (ms: number) => Promise<{ images: number; duree: number; fps: number; pire: number; p95: number }>;
    __evenements: string[];
    __chargements: number;
    __soleil?: (v: boolean) => void;
    __dessin?: (v: boolean) => void;
  }
}
window.__evenements = [];
window.__chargements = 0;

window.__mesurer = async (ms: number) => {
  const carte = window.__carte!;
  const temps: number[] = [];
  const debut = performance.now();
  let precedent = debut;
  const c0 = carte.getCenter();
  const z0 = carte.getZoom();
  await new Promise<void>((fin) => {
    const pas = (t: number) => {
      temps.push(t - precedent);
      precedent = t;
      const k = (t - debut) / ms;
      // va-et-vient + zoom léger : force le rendu de chaque image
      carte.jumpTo({ center: [c0.lng + Math.sin(k * Math.PI * 2) * 0.01, c0.lat + Math.cos(k * Math.PI * 2) * 0.005], zoom: z0 + Math.sin(k * Math.PI * 4) * 0.3 });
      if (t - debut < ms) requestAnimationFrame(pas);
      else fin();
    };
    requestAnimationFrame(pas);
  });
  carte.jumpTo({ center: c0, zoom: z0 });
  const duree = performance.now() - debut;
  const tri = [...temps.slice(1)].sort((a, b) => a - b);
  return { images: temps.length, duree: Math.round(duree), fps: Math.round((temps.length / duree) * 1000 * 10) / 10, pire: Math.round(tri[tri.length - 1]), p95: Math.round(tri[Math.floor(tri.length * 0.95)]) };
};

function Demo() {
  const [soleil, setSoleil] = useState(params.get("soleil") === "1");
  const [dessinActif, setDessinActif] = useState(params.get("dessin") === "1");
  const [polygones, setPolygones] = useState(TERRITOIRES);
  const [selection, setSelection] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  window.__soleil = setSoleil;
  window.__dessin = setDessinActif;

  const sourcePoints = useCallback(async (z: ZoneCarte, zoom: number, signal: AbortSignal): Promise<ElementCarte[]> => {
    await new Promise((r) => setTimeout(r, 30)); // latence réseau simulée
    if (signal.aborted) throw new DOMException("annulé", "AbortError");
    window.__chargements++;
    const dedans = POINTS.filter((p) => p.lat >= z.minLat && p.lat <= z.maxLat && p.lng >= z.minLng && p.lng <= z.maxLng);
    return regrouper(dedans, zoom, { seuil: Number(params.get("seuil") ?? 6000) }) as ElementCarte[];
  }, []);
  const couleur = useCallback((p: PointCarte) => {
    const d = p.donnees as { statut: string; base: string; tentatives: number };
    return d.statut === "pasla" ? couleurTentatives(d.base, d.tentatives) : d.base;
  }, []);
  const pictogramme = useCallback((p: PointCarte) => {
    const d = p.donnees as { statut: string; accroche: boolean };
    if (d.statut === "rdv") return "RDV";
    if (d.statut === "vendu") return "$";
    if (d.statut === "pasla" && d.accroche) return "✉";
    return null;
  }, []);
  const equipe = useMemo(
    () => [
      { id: "v1", nom: "Jo Tremblay", lat: 46.862, lng: -71.285, at: new Date().toISOString() },
      { id: "v2", nom: "Marie Gagnon", lat: 46.858, lng: -71.262, at: new Date(Date.now() - 20 * 60_000).toISOString() },
    ],
    [],
  );

  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column" }}>
      <div className="barre">
        <button onClick={() => setSoleil((v) => !v)}>{soleil ? "☀ Plein soleil" : "Normal"}</button>
        <button onClick={() => setDessinActif((v) => !v)}>{dessinActif ? "Dessin…" : "Dessiner"}</button>
        <span id="message">{message}</span>
      </div>
      <div style={{ flex: 1, position: "relative" }}>
        <CartePap
          centre={[-71.278, 46.861]}
          zoom={Number(params.get("zoom") ?? 14.3)}
          sourcePoints={sourcePoints}
          couleur={couleur}
          pictogramme={pictogramme}
          onPoint={(p) => {
            setSelection(p.id);
            setMessage(`Porte ${p.id}`);
            window.__evenements.push(`point:${p.id}`);
          }}
          onAppuiLong={(lat, lng) => {
            setMessage(`Appui long ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
            window.__evenements.push(`appui:${lat.toFixed(5)},${lng.toFixed(5)}`);
          }}
          polygones={polygones}
          dessin={{
            actif: dessinActif,
            onFini: (poly) => {
              setPolygones((t) => [...t, { id: `t${t.length + 1}`, nom: "Nouveau secteur", couleur: "#ea580c", polygone: poly }]);
              setDessinActif(false);
              window.__evenements.push(`fini:${poly.coordinates[0].length}`);
            },
            onAnnule: () => setDessinActif(false),
          }}
          maPosition={{ lat: 46.8655, lng: -71.279, precisionM: 35 }}
          equipe={equipe}
          modePleinSoleil={soleil}
          selection={selection}
          onErreur={(e) => setMessage(String(e))}
          onPrete={(c) => {
            window.__carte = c;
            window.__evenements.push("prete");
          }}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById("racine")!).render(<Demo />);
