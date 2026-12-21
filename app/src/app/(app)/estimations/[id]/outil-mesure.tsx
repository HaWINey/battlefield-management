"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Map as IconeCarte, Minus, Plus, Ruler, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { demander } from "@/components/ui/confirmation";
import {
  latLngVersPixel, mesurerForme, piedsParPixelCarte, piedsParPixelPlan, pixelVersLatLng, total,
  type Forme, type Pt, type RefImage,
} from "@/lib/estimate/mesure-image";

const TAILLE = 640; // taille logique de l'image satellite (voir /api/estimations/carte)
const n1 = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 1 });

export interface CibleMesure { cle: string; libelle: string; unite: string }
type Mode = "surface" | "longueur" | "echelle";

/**
 * T12.9 — Mesure sur carte satellite (R22) ou sur l'image d'un plan (R23) : cliquer les coins d'une surface ou les
 * points d'une longueur ; plusieurs formes s'additionnent ; « Appliquer » écrit le total dans le paramètre choisi.
 */
export function OutilMesure({ cibles, centreInitial, adresseInitiale, onAppliquer, onFermer }: {
  cibles: CibleMesure[];
  centreInitial: { lat: number; lng: number } | null;
  adresseInitiale: string;
  onAppliquer: (cle: string, valeur: number, ref: RefImage) => Promise<void>;
  onFermer: () => void;
}) {
  const [source, setSource] = useState<"CARTE" | "PLAN">("CARTE");
  const [centre, setCentre] = useState(centreInitial);
  const [zoom, setZoom] = useState(20);
  const [recherche, setRecherche] = useState(adresseInitiale);
  const [resultats, setResultats] = useState<{ label: string; lat: number; lng: number }[]>([]);
  const [planUrl, setPlanUrl] = useState<string | null>(null);
  const [planTaille, setPlanTaille] = useState<{ l: number; h: number } | null>(null);
  const [echelle, setEchelle] = useState<{ a: Pt; b: Pt; pi: number } | null>(null);
  const [pointsEchelle, setPointsEchelle] = useState<Pt[]>([]);
  const [mode, setMode] = useState<Mode>("surface");
  // Carte : formes en [lat, lng] (indépendantes du cadrage) ; plan : en pixels de l'image.
  const [formes, setFormes] = useState<Forme[]>([]);
  const [enCours, setEnCours] = useState<Pt[]>([]);
  const [cible, setCible] = useState(cibles[0]?.cle ?? "");
  const [busy, setBusy] = useState(false);
  const [charge, setCharge] = useState(false);
  const boite = useRef<HTMLDivElement>(null);

  useEffect(() => { setFormes([]); setEnCours([]); }, [source]);

  const largeurLogique = source === "CARTE" ? TAILLE : planTaille?.l ?? 1000;
  const hauteurLogique = source === "CARTE" ? TAILLE : planTaille?.h ?? 1000;
  const piParPx = source === "CARTE"
    ? (centre ? piedsParPixelCarte(centre.lat, zoom) : null)
    : echelle ? piedsParPixelPlan(echelle.a, echelle.b, echelle.pi) : null;
  // Formes en pixels logiques de la vue courante.
  const versVue = (p: Pt): Pt => (source === "CARTE" && centre ? latLngVersPixel(p, centre, zoom, TAILLE) : p);
  const depuisVue = (p: Pt): Pt => (source === "CARTE" && centre ? pixelVersLatLng(p, centre, zoom, TAILLE) : p);
  const formesVue = useMemo(() => formes.map((f) => ({ ...f, points: f.points.map(versVue) })), [formes, centre, zoom, source]); // eslint-disable-line react-hooks/exhaustive-deps
  const enCoursVue = enCours.map(versVue);

  const clic = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = boite.current?.getBoundingClientRect();
    if (!r) return;
    const p: Pt = [((e.clientX - r.left) / r.width) * largeurLogique, ((e.clientY - r.top) / r.height) * hauteurLogique];
    if (mode === "echelle") {
      const pts = [...pointsEchelle, p].slice(-2);
      setPointsEchelle(pts);
      if (pts.length === 2) {
        void demander({ titre: "Échelle du plan", libelle: "Distance réelle entre ces 2 points, en pieds", aide: "Ex. 12,5", type: "nombre", action: "Appliquer" }).then((rep) => {
          const d = Number((rep ?? "").replace(",", "."));
          if (d > 0) { setEchelle({ a: pts[0], b: pts[1], pi: d }); setMode("surface"); } else setPointsEchelle([]);
        });
      }
      return;
    }
    setEnCours((c) => [...c, depuisVue(p)]);
  };
  const fermerForme = () => {
    if ((mode === "surface" && enCours.length >= 3) || (mode === "longueur" && enCours.length >= 2)) setFormes((f) => [...f, { type: mode, points: enCours }]);
    setEnCours([]);
  };
  const deplacer = (dx: number, dy: number) => { if (centre) { const [lat, lng] = pixelVersLatLng([TAILLE / 2 + dx, TAILLE / 2 + dy], centre, zoom, TAILLE); setCentre({ lat, lng }); setCharge(true); } };
  const chercher = async () => {
    const r = await fetch(`/api/geocode?q=${encodeURIComponent(recherche)}`).then((x) => x.json()).catch(() => ({ results: [] }));
    setResultats(r.results ?? []);
    if (!(r.results ?? []).length) toast.error("Adresse introuvable");
  };
  const ouvrirPlan = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { toast.error("Choisissez une image du plan (PNG ou JPG ; pour un PDF, une capture de la page)."); return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { setPlanTaille({ l: img.naturalWidth, h: img.naturalHeight }); setPlanUrl(url); setEchelle(null); setPointsEchelle([]); setMode("echelle"); };
    img.src = url;
  };

  const totSurface = piParPx ? total(formesVue, "surface", piParPx) : 0;
  const totLongueur = piParPx ? total(formesVue, "longueur", piParPx) : 0;
  const cibleChoisie = cibles.find((c) => c.cle === cible);
  const valeur = cibleChoisie && /pi²|m²/.test(cibleChoisie.unite) ? totSurface : totLongueur;
  const image = source === "CARTE" ? (centre ? `/api/estimations/carte?lat=${centre.lat.toFixed(7)}&lng=${centre.lng.toFixed(7)}&zoom=${zoom}` : null) : planUrl;
  const pointsSvg = (p: Pt[]) => p.map((x) => x.join(",")).join(" ");

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-2 sm:p-6" role="dialog" aria-label="Mesurer">
      <div className="w-full max-w-5xl space-y-3 rounded-lg bg-background p-3 shadow-xl sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={source === "CARTE" ? "default" : "outline"} onClick={() => setSource("CARTE")}><IconeCarte className="mr-1 h-4 w-4" />Carte satellite</Button>
          <Button size="sm" variant={source === "PLAN" ? "default" : "outline"} onClick={() => setSource("PLAN")}><Ruler className="mr-1 h-4 w-4" />Plan (image)</Button>
          <Button size="icon" variant="ghost" className="ml-auto" onClick={onFermer} title="Fermer"><X className="h-5 w-5" /></Button>
        </div>

        {source === "CARTE" ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Input className="h-9 min-w-[16rem] flex-1" value={recherche} onChange={(e) => setRecherche(e.target.value)} onKeyDown={(e) => e.key === "Enter" && chercher()} placeholder="Adresse de la propriété" />
            <Button size="sm" variant="outline" onClick={chercher}>Chercher</Button>
            {resultats.length > 0 && (
              <select className="h-9 max-w-xs rounded-md border border-input bg-background px-2 text-xs" value="" onChange={(e) => { const r = resultats[Number(e.target.value)]; if (r) { setCentre({ lat: r.lat, lng: r.lng }); setResultats([]); setCharge(true); } }}>
                <option value="">{resultats.length} résultat(s)…</option>
                {resultats.map((r, i) => <option key={i} value={i}>{r.label}</option>)}
              </select>
            )}
            <span className="flex items-center gap-1">
              <Button size="icon" variant="outline" className="h-8 w-8" disabled={zoom <= 17} onClick={() => { setZoom((z) => z - 1); setCharge(true); }}><Minus className="h-4 w-4" /></Button>
              <span className="w-14 text-center text-xs">zoom {zoom}</span>
              <Button size="icon" variant="outline" className="h-8 w-8" disabled={zoom >= 21} onClick={() => { setZoom((z) => z + 1); setCharge(true); }}><Plus className="h-4 w-4" /></Button>
            </span>
            <span className="flex gap-1 text-xs">
              {([["↑", 0, -1], ["↓", 0, 1], ["←", -1, 0], ["→", 1, 0]] as const).map(([t, x, y]) => <Button key={t} size="sm" variant="outline" className="h-8 px-2" disabled={!centre} onClick={() => deplacer(x * 240, y * 240)}>{t}</Button>)}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input type="file" accept="image/*" onChange={(e) => ouvrirPlan(e.target.files?.[0])} className="text-xs" />
            {planUrl && <Button size="sm" variant={mode === "echelle" ? "default" : "outline"} onClick={() => { setMode("echelle"); setPointsEchelle([]); }}>Échelle (2 points)</Button>}
            {echelle ? <span className="text-xs text-success">Échelle : {n1(echelle.pi)} pi entre les 2 points</span> : planUrl ? <span className="text-xs text-warning">Cliquez 2 points dont vous connaissez la distance (une cote du plan).</span> : null}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Button size="sm" variant={mode === "surface" ? "default" : "outline"} onClick={() => { setMode("surface"); setEnCours([]); }}>Surface</Button>
          <Button size="sm" variant={mode === "longueur" ? "default" : "outline"} onClick={() => { setMode("longueur"); setEnCours([]); }}>Longueur</Button>
          <Button size="sm" variant="outline" disabled={enCours.length < (mode === "surface" ? 3 : 2)} onClick={fermerForme}>Terminer la forme</Button>
          {enCours.length > 0 && <Button size="sm" variant="ghost" onClick={() => setEnCours((c) => c.slice(0, -1))}>Annuler le dernier point</Button>}
          <span className="text-xs text-muted-foreground">Cliquez les coins un à un, puis « Terminer la forme ». Plusieurs formes s&apos;additionnent.</span>
        </div>

        <div ref={boite} onClick={clic} className={cn("relative mx-auto w-full cursor-crosshair select-none overflow-hidden rounded border bg-muted", source === "CARTE" ? "max-w-[640px]" : "")} style={{ aspectRatio: `${largeurLogique} / ${hauteurLogique}` }}>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" draggable={false} onLoad={() => setCharge(false)} onError={() => { setCharge(false); toast.error("Image indisponible"); }} className="absolute inset-0 h-full w-full object-fill" />
          ) : (
            <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">{source === "CARTE" ? "Cherchez l'adresse de la propriété." : "Choisissez l'image du plan."}</p>
          )}
          {charge && <Loader2 className="absolute right-2 top-2 h-5 w-5 animate-spin text-white" />}
          <svg viewBox={`0 0 ${largeurLogique} ${hauteurLogique}`} className="pointer-events-none absolute inset-0 h-full w-full">
            {formesVue.map((f, i) => f.type === "surface"
              ? <polygon key={i} points={pointsSvg(f.points)} fill="rgba(236,72,153,0.25)" stroke="#ec4899" strokeWidth={largeurLogique / 320} />
              : <polyline key={i} points={pointsSvg(f.points)} fill="none" stroke="#38bdf8" strokeWidth={largeurLogique / 220} />)}
            {enCoursVue.length > 0 && <polyline points={pointsSvg(mode === "surface" && enCoursVue.length > 2 ? [...enCoursVue, enCoursVue[0]] : enCoursVue)} fill={mode === "surface" ? "rgba(250,204,21,0.2)" : "none"} stroke="#facc15" strokeDasharray={`${largeurLogique / 120}`} strokeWidth={largeurLogique / 320} />}
            {[...enCoursVue, ...pointsEchelle].map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={largeurLogique / 200} fill="#facc15" stroke="#000" strokeWidth={largeurLogique / 800} />)}
          </svg>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          {formes.map((f, i) => (
            <span key={i} className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
              {f.type === "surface" ? "Surface" : "Longueur"} {i + 1} : {piParPx ? n1(mesurerForme(formesVue[i], piParPx)) : "—"} {f.type === "surface" ? "pi²" : "pi"}
              <button type="button" onClick={() => setFormes((x) => x.filter((_, j) => j !== i))} title="Retirer"><Trash2 className="h-3 w-3" /></button>
            </span>
          ))}
          <span className="ml-auto font-medium">Total : {n1(totSurface)} pi² · {n1(totLongueur)} pi</span>
        </div>
        {source === "CARTE" && <p className="text-xs text-muted-foreground">Précision de l&apos;imagerie : environ ± 5 % (arbres, ombres, toits en débord). La soumission rappellera de confirmer sur place.</p>}

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm">Écrire dans</span>
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={cible} onChange={(e) => setCible(e.target.value)}>
            {cibles.map((c) => <option key={c.cle} value={c.cle}>{c.libelle} ({c.unite})</option>)}
          </select>
          <Button
            className="ml-auto"
            disabled={busy || !piParPx || !(valeur > 0) || !cibleChoisie}
            onClick={async () => {
              setBusy(true);
              try {
                await onAppliquer(cible, valeur, {
                  source, params: [cible], formes,
                  centre: source === "CARTE" && centre ? { ...centre, zoom } : null,
                  piParPx: source === "PLAN" ? piParPx : null,
                });
              } finally { setBusy(false); }
            }}
          >{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Appliquer {cibleChoisie ? `${n1(valeur)} ${cibleChoisie.unite}` : ""}</Button>
        </div>
      </div>
    </div>
  );
}
