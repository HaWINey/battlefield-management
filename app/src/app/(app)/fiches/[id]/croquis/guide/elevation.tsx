"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import type { UniteSaisie } from "@/lib/fiches/mesure-libre";
import { elevationEnSvg, elevationsFiche, versEcran, type Elevation, type Primitive, type RoleElevation } from "@/lib/fiches/guide/elevation";
import { PanneauGuide } from "./panneau-guide";

/** Couleurs par JETONS du thème (le PDF, lui, utilise COULEURS_ELEVATION du module). */
const CLASSES: Record<RoleElevation, string> = {
  contour: "stroke-foreground fill-background",
  plafond: "stroke-muted-foreground fill-none",
  sol: "stroke-foreground fill-none",
  ouverture: "stroke-info fill-info-doux",
  cadrage: "stroke-info-bord fill-none",
  sens: "stroke-info fill-none",
  service: "stroke-warning fill-warning-doux",
  armoire: "stroke-foreground fill-muted",
  comptoir: "stroke-foreground fill-muted-foreground/30",
  appareil: "stroke-muted-foreground fill-background",
  dosseret: "stroke-success fill-success-doux",
  ceramique: "stroke-info fill-info-doux/60",
  obstacle: "stroke-primary fill-primary/10",
  demolir: "stroke-destructive fill-destructive",
  cote: "stroke-foreground fill-foreground",
  texte: "stroke-none fill-foreground",
  rampant: "stroke-none fill-muted-foreground",
};

function Dessin({ el }: { el: Elevation }) {
  const v = versEcran(el);
  const ep = Math.max(6, el.cadre.l / 400);
  const tiret = (q: Primitive) => (q.pointille ? `${ep * 4} ${ep * 3}` : undefined);
  const idMotif = `hachure-${el.murRef}`;
  return (
    <svg viewBox={`0 0 ${v.largeur} ${v.hauteur}`} className="h-auto w-full" role="img" aria-label={`Élévation : ${el.titre}`} data-elevation-svg={el.murRef}>
      <defs>
        <pattern id={idMotif} patternUnits="userSpaceOnUse" width={ep * 8} height={ep * 8} patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={ep * 8} className="stroke-destructive" strokeWidth={ep * 1.2} />
        </pattern>
      </defs>
      {el.primitives.map((q, k) => {
        const w = q.role === "contour" || q.role === "sol" ? ep * 1.8 : q.role === "cote" ? ep * 0.6 : ep;
        const cls = CLASSES[q.role];
        if (q.t === "rect" || q.t === "poly") {
          const dessine = (extra: React.SVGProps<SVGRectElement & SVGPolygonElement>) => (q.t === "rect"
            ? <rect x={v.x(q.x)} y={v.y(q.y + q.h)} width={q.l} height={q.h} {...extra} />
            : <polygon points={q.points.map(([x, y]) => `${v.x(x)},${v.y(y)}`).join(" ")} {...extra} />);
          return (
            <g key={k} data-role={q.role} data-ref={q.ref}>
              {dessine({ className: cls, strokeWidth: w, strokeDasharray: tiret(q) })}
              {q.hachure && dessine({ fill: `url(#${idMotif})`, stroke: "none" })}
            </g>
          );
        }
        if (q.t === "ligne") return <line key={k} data-role={q.role} x1={v.x(q.x1)} y1={v.y(q.y1)} x2={v.x(q.x2)} y2={v.y(q.y2)} className={cls} strokeWidth={w} strokeDasharray={tiret(q)} />;
        if (q.t === "cercle") return <circle key={k} data-role={q.role} data-ref={q.ref} cx={v.x(q.x)} cy={v.y(q.y)} r={q.r} className={q.hachure ? "fill-destructive-doux stroke-destructive" : cls} strokeWidth={w} strokeDasharray={tiret(q)} />;
        const x = v.x(q.x), y = v.y(q.y);
        return (
          <text key={k} data-role={q.role} x={x} y={y} fontSize={q.taille} textAnchor={q.ancre === "debut" ? "start" : q.ancre === "fin" ? "end" : "middle"}
            transform={q.vertical ? `rotate(-90 ${x} ${y})` : undefined} className={cn("stroke-none", q.pointille ? "fill-warning" : q.role === "demolir" ? "fill-destructive font-bold" : "fill-foreground")}>
            {q.texte}
          </text>
        );
      })}
    </svg>
  );
}

/**
 * ÉLÉVATION de chaque mur : vue de face cotée, d'un mur à l'autre avec les flèches. Rien n'est modifié ici :
 * c'est une lecture de la fiche. « Télécharger » donne le SVG exact qui va dans le PDF.
 */
export function ElevationMurs({ fiche, unite, murRef = null, armoiresExistantesADemolir = false, surFermer }: {
  fiche: FicheSaisie;
  unite: UniteSaisie;
  /** Mur montré à l'ouverture (sinon le premier). */
  murRef?: string | null;
  armoiresExistantesADemolir?: boolean;
  surFermer: () => void;
}) {
  const [demolir, setDemolir] = useState(armoiresExistantesADemolir);
  const elevations = useMemo(() => elevationsFiche(fiche, { unite, armoiresExistantesADemolir: demolir }).filter((e) => fiche.murs[e.index].genre !== "OUVERT"), [fiche, unite, demolir]);
  const [i, setI] = useState(() => Math.max(0, elevations.findIndex((e) => e.murRef === murRef)));
  const el = elevations[Math.min(i, elevations.length - 1)];
  const aller = (pas: 1 | -1) => setI((x) => (x + pas + elevations.length) % elevations.length);
  const telecharger = () => {
    if (!el) return;
    const url = URL.createObjectURL(new Blob([elevationEnSvg(el, { largeurPx: 1600 })], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `elevation-${(fiche.nom || "piece").replace(/[^\p{L}\p{N}-]+/gu, "-")}-mur-${el.index + 1}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!el) {
    return (
      <PanneauGuide data="elevation" titre="Élévations" surFermer={surFermer}>
        <p className="text-base text-muted-foreground">Dessinez d&apos;abord la pièce : chaque mur aura sa vue de face.</p>
      </PanneauGuide>
    );
  }
  return (
    <PanneauGuide data="elevation" titre={`Élévation · ${el.titre}`} sousTitre={el.schematique ? "Schématique : des mesures manquent" : `Mur ${el.index + 1} sur ${fiche.murs.length}`} surFermer={surFermer}
      pied={
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" className="h-14 w-14 shrink-0" aria-label="Mur précédent" data-elevation-precedent disabled={elevations.length < 2} onClick={() => aller(-1)}><ChevronLeft className="h-7 w-7" /></Button>
          <Button type="button" variant="outline" className="h-14 flex-1 text-base" data-elevation-telecharger onClick={telecharger}><Download className="h-5 w-5" /> Télécharger (SVG)</Button>
          <Button type="button" variant="outline" className="h-14 w-14 shrink-0" aria-label="Mur suivant" data-elevation-suivant disabled={elevations.length < 2} onClick={() => aller(1)}><ChevronRight className="h-7 w-7" /></Button>
        </div>
      }>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" data-elevation-murs>
        {elevations.map((e, k) => (
          <button key={e.murRef} type="button" data-elevation-mur={e.murRef} onClick={() => setI(k)}
            className={cn("h-14 shrink-0 rounded-full border px-4 text-base font-medium", e.murRef === el.murRef ? "border-primary bg-primary text-primary-foreground" : "bg-card", e.aDemolir && e.murRef !== el.murRef && "border-destructive-bord text-destructive")}>
            {e.titre}
          </button>
        ))}
      </div>
      <div className="rounded-lg border bg-white p-2 dark:bg-zinc-950" data-elevation={el.murRef}>
        <Dessin el={el} />
      </div>
      <label className="flex min-h-14 items-center gap-3 rounded-lg border px-3 text-base" data-elevation-demolir>
        <input type="checkbox" className="h-6 w-6" checked={demolir} onChange={(e) => setDemolir(e.target.checked)} />
        Armoires et comptoirs existants à démolir (hachurés)
      </label>
      {el.manques.length > 0 && (
        <div className="rounded-md border border-warning-bord bg-warning-doux px-3 py-2 text-sm text-warning" data-elevation-manques>
          <p className="font-semibold">À mesurer pour coter juste :</p>
          <ul className="list-disc pl-5">{el.manques.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {el.hypotheses.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground" data-elevation-hypotheses>
          {el.hypotheses.map((h) => <li key={h}>{h}</li>)}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Légende : pointillé orange = valeur supposée (« ~ »), hachures rouges = à démolir, vert = dosseret, bleu pâle = ouvertures et céramique.</p>
    </PanneauGuide>
  );
}
