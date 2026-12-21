"use client";

/**
 * Assistant « Plan importé » (image, PDF, DXF) : fond zoomable au doigt, échelle sur une cote connue,
 * contour tracé point par point, murs créés, plan contre réel. Plan mesures-reekon § 4.7, lot E.
 * Calcul : lib/fiches/methodes/plan-importe.ts ; PDF → image : ./plan-actions.ts. Branchement : integration/E.md.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, FileUp, Keyboard, Loader2, RotateCcw, Ruler, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { afficherEcart, afficherMesure } from "@/lib/fiches/mesure-libre";
import type { MurReleve, Point } from "@/lib/fiches/methodes/commun";
import {
  accrocher, bornesTraits, comparerPlanReel, contourEnMurs, echelleDepuisCote, lireDxf, longueurMm, pointsAccroche, traitsDxf, type Echelle, type Verdict,
} from "@/lib/fiches/methodes/plan-importe";
import { CadreMethode, GrosChiffre, PaveMethode, texteAire, texteMm, useConsommer, useMesuresRuban, type EntreeMesure, type PropsMethode } from "./commun";
import { pagePlanPdf } from "./plan-actions";

export interface ResultatMethodePlan {
  /** Murs tracés sur le plan (sens horaire) : longueur mm + cap. Ce sont des cotes DU PLAN, à vérifier au ruban. */
  murs: MurReleve[];
  /** Coins (mm), premier coin à l'origine. */
  coinsMm: Point[];
  aireMm2: number;
  /** Échelle retenue (mm réels par pixel du fond). */
  mmParUnite: number;
  source: "image" | "pdf" | "dxf";
}

/** Cotes DU PLAN par mur (ref → mm), gardées sur l'appareil pour « plan contre réel » après le tour au ruban. */
const cleCotesPlan = (ficheId: string) => `croquis:plan:v1:${ficheId}`;
export function garderCotesPlan(ficheId: string, cotes: Record<string, number>) {
  try { window.localStorage.setItem(cleCotesPlan(ficheId), JSON.stringify(cotes)); } catch { /* stockage refusé */ }
}
export function lireCotesPlan(ficheId: string): Record<string, number> {
  try {
    const x = JSON.parse(window.localStorage.getItem(cleCotesPlan(ficheId)) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(x).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])));
  } catch { return {}; }
}

type Fond =
  | { genre: "image"; url: string; l: number; h: number; source: "image" | "pdf"; pages: number; page: number; fichier: File | null }
  | { genre: "dxf"; traits: Point[][]; accroche: Point[]; l: number; h: number; mmParUnite: number | null; unite: string | null; ignorees: number };

type Etape = "charger" | "echelle" | "contour" | "murs";

const NOM_UNITE: Record<number, string> = { 1: "pouces", 2: "pieds", 4: "millimètres", 5: "centimètres", 6: "mètres", 14: "décimètres" };
const COULEUR_VERDICT: Record<Verdict, string> = { concorde: "text-success", "petit-ecart": "text-warning", ecart: "text-destructive", "a-mesurer": "text-muted-foreground" };
const LIBELLE_VERDICT: Record<Verdict, string> = { concorde: "concorde", "petit-ecart": "petit écart", ecart: "ÉCART", "a-mesurer": "à mesurer" };

export function PlanImporte({ mursFiche, ruban, entree, unite = "pi-po", surPrise, surTermine, surFermer }: PropsMethode<ResultatMethodePlan> & {
  /** Murs actuels de la fiche (même ordre que le contour tracé) : pour « plan contre réel ». */
  mursFiche?: { nom: string; mm: number | null }[];
}) {
  const [fond, setFond] = useState<Fond | null>(null);
  const [etape, setEtape] = useState<Etape>("charger");
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ptsEchelle, setPtsEchelle] = useState<Point[]>([]);
  const [echelle, setEchelle] = useState<Echelle | null>(null);
  const [contour, setContour] = useState<Point[]>([]);
  const [redresser, setRedresser] = useState(false);
  const [pave, setPave] = useState(false);
  const entreeFichier = useRef<HTMLInputElement>(null);

  // Image locale : libérée quand on change de fond ou qu'on ferme.
  useEffect(() => () => { if (fond?.genre === "image" && fond.source === "image") URL.revokeObjectURL(fond.url); }, [fond]);

  const ecoute = useMesuresRuban(Boolean(ruban?.actif) && etape === "echelle" && ptsEchelle.length === 2 && !pave, ruban?.uniteNue ?? "po");
  const poserEchelle = (mm: number, source: EntreeMesure["source"], texteBrut: string | null) => {
    if (ptsEchelle.length !== 2 || !(mm > 0)) return;
    const e = echelleDepuisCote(ptsEchelle[0], ptsEchelle[1], mm);
    if (!e) { setErreur("Les deux points se confondent : touchez les deux bouts de la cote."); return; }
    setEchelle(e);
    surPrise?.({ mm, texteBrut, source, quoi: "Plan importé : cote de mise à l'échelle" });
    setEtape("contour");
  };
  useConsommer([ecoute.derniere, entree], (e) => { if (etape === "echelle") poserEchelle(e.mm, e.source, e.texteBrut); });

  const resultat = useMemo(() => (echelle && contour.length >= 3 ? contourEnMurs(contour, echelle, { redresser }) : null), [echelle, contour, redresser]);
  const comparaison = useMemo(
    () => (resultat && mursFiche && mursFiche.length === resultat.murs.length && mursFiche.some((m) => m.mm !== null)
      ? comparerPlanReel(resultat.murs.map((m) => m.longueurMm), mursFiche.map((m) => m.mm)) : null),
    [resultat, mursFiche],
  );

  const charger = async (f: File | null, page = 1) => {
    if (!f) return;
    setErreur(null);
    setCharge(true);
    try {
      if (/\.dxf$/i.test(f.name)) {
        const d = lireDxf(await f.text());
        if (!d || !d.entites.length) { setErreur("DXF illisible : seul le DXF texte (ASCII) avec des lignes, polylignes, arcs ou cercles est lu."); return; }
        const t = traitsDxf(d);
        const b = bornesTraits(t)!;
        const k = 1000 / Math.max(b.maxX - b.minX, b.maxY - b.minY, 1e-9);
        const enPx = (p: Point): Point => [(p[0] - b.minX) * k, (p[1] - b.minY) * k];
        setFond({
          genre: "dxf", traits: t.map((l) => l.map(enPx)), accroche: pointsAccroche(d).map(enPx),
          l: (b.maxX - b.minX) * k || 1, h: (b.maxY - b.minY) * k || 1,
          mmParUnite: d.mmParUnite ? d.mmParUnite / k : null, unite: d.unitesCode !== null ? NOM_UNITE[d.unitesCode] ?? null : null, ignorees: d.ignorees,
        });
      } else if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        const fd = new FormData();
        fd.append("plan", f);
        const r = await pagePlanPdf(fd, page);
        if (!r.ok || !r.image) { setErreur(r.error ?? "PDF illisible."); return; }
        setFond({ genre: "image", url: r.image, l: r.largeurPx ?? 1000, h: r.hauteurPx ?? 1000, source: "pdf", pages: r.pages ?? 1, page: r.page ?? 1, fichier: f });
      } else if (f.type.startsWith("image/")) {
        const url = URL.createObjectURL(f);
        const img = new Image();
        await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error("image")); img.src = url; });
        setFond({ genre: "image", url, l: img.naturalWidth, h: img.naturalHeight, source: "image", pages: 1, page: 1, fichier: f });
      } else {
        setErreur("Format non reconnu : image (JPEG, PNG…), PDF ou DXF.");
        return;
      }
      setPtsEchelle([]); setEchelle(null); setContour([]); setEtape("echelle");
    } catch {
      setErreur("Impossible de lire ce fichier (pas de réseau pour un PDF ?).");
    } finally {
      setCharge(false);
    }
  };

  const surToucher = (p: Point, k: number) => {
    if (!fond) return;
    const q = fond.genre === "dxf" ? accrocher(p, fond.accroche, 16 / k) : p;
    if (etape === "echelle") setPtsEchelle((x) => (x.length >= 2 ? [q] : [...x, q]));
    else if (etape === "contour") {
      if (contour.length >= 3 && Math.hypot(q[0] - contour[0][0], q[1] - contour[0][1]) <= 24 / k) { setEtape("murs"); return; }
      setContour((c) => [...c, q]);
    }
  };

  const terminer = () => {
    if (!resultat || !echelle || !fond) return;
    surTermine({ murs: resultat.murs, coinsMm: resultat.coins, aireMm2: resultat.aireMm2, mmParUnite: echelle.mmParUnite, source: fond.genre === "dxf" ? "dxf" : fond.source });
  };

  const aide = etape === "echelle"
    ? ptsEchelle.length < 2 ? `Touchez les deux bouts d'une cote connue (${ptsEchelle.length}/2). Pincez pour zoomer, glissez pour déplacer.` : "Entrez la vraie longueur de cette cote (pavé ou ruban)."
    : etape === "contour" ? (contour.length < 3 ? "Touchez les coins de la pièce dans l'ordre." : "Coin suivant… touchez le premier coin pour fermer.") : null;

  return (
    <CadreMethode titre="Plan importé" sousTitre="Image, PDF ou DXF : mise à l'échelle, contour, murs" surFermer={surFermer}
      pied={etape === "murs" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => setEtape("contour")}><Undo2 className="h-5 w-5" /> Retoucher</Button>
          <Button type="button" className="h-14 text-base" disabled={!resultat} onClick={terminer} data-plan-creer-murs><Check className="h-5 w-5" /> Créer les murs</Button>
        </div>
      ) : undefined}>
      <input ref={entreeFichier} type="file" accept="image/*,application/pdf,.pdf,.dxf" className="hidden" data-plan-fichier
        onChange={(e) => { void charger(e.target.files?.[0] ?? null); e.target.value = ""; }} />

      {erreur && <p className="rounded-xl border border-destructive-bord bg-destructive-doux p-3 font-medium text-destructive" data-plan-erreur>{erreur}</p>}

      {etape === "charger" || !fond ? (
        <div className="space-y-3">
          <Button type="button" className="h-16 w-full text-lg" disabled={charge} onClick={() => entreeFichier.current?.click()} data-plan-choisir>
            {charge ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileUp className="h-6 w-6" />} Choisir un plan (image, PDF, DXF)
          </Button>
          <p className="text-sm text-muted-foreground">Photo ou numérisation d&apos;un plan, PDF d&apos;architecte (première page, ou la page choisie), ou fichier DXF. Rien n&apos;est enregistré : le plan sert seulement à tracer les murs.</p>
        </div>
      ) : (
        <>
          {aide && <p className="rounded-xl border bg-muted/40 p-3 text-center text-base font-medium" data-plan-aide={etape}>{aide}</p>}
          <Visionneuse fond={fond} ptsEchelle={ptsEchelle} contour={contour} ferme={etape === "murs"} surToucher={surToucher} />

          {fond.genre === "image" && fond.source === "pdf" && fond.pages > 1 && (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm">Page {fond.page} sur {fond.pages}</span>
              <Button type="button" variant="outline" className="h-14" disabled={charge || fond.page <= 1} onClick={() => void charger(fond.fichier, fond.page - 1)}>Page précédente</Button>
              <Button type="button" variant="outline" className="h-14" disabled={charge || fond.page >= fond.pages} onClick={() => void charger(fond.fichier, fond.page + 1)}>Page suivante</Button>
            </div>
          )}
          {fond.genre === "dxf" && fond.ignorees > 0 && <p className="text-xs text-muted-foreground">{fond.ignorees} élément(s) du DXF non affichés (textes, cotes, blocs).</p>}

          {etape === "echelle" && (
            <div className="space-y-2">
              {ptsEchelle.length === 2 && (
                <>
                  <GrosChiffre etiquette="Cote sur le plan" valeur={ecoute.enCours || ecoute.refus || "Vraie longueur ?"} ton={ecoute.refus ? "danger" : "attente"} detail={ruban?.actif ? "Mesurez-la au ruban, ou tapez-la au pavé." : undefined} />
                  <Button type="button" className="h-14 w-full text-base" onClick={() => setPave(true)} data-plan-cote><Keyboard className="h-5 w-5" /> Taper la vraie longueur</Button>
                </>
              )}
              {fond.genre === "dxf" && fond.mmParUnite && (
                <Button type="button" variant="outline" className="h-14 w-full text-base" onClick={() => { setEchelle({ mmParUnite: fond.mmParUnite! }); setEtape("contour"); }} data-plan-unites-dxf>
                  <Ruler className="h-5 w-5" /> Échelle du fichier ({fond.unite ?? "unités du DXF"})
                </Button>
              )}
              <Button type="button" variant="ghost" className="h-14 w-full" onClick={() => entreeFichier.current?.click()}>Changer de plan</Button>
            </div>
          )}

          {etape === "contour" && (
            <div className="grid grid-cols-3 gap-2">
              <Button type="button" variant="outline" className="h-14" disabled={!contour.length} onClick={() => setContour((c) => c.slice(0, -1))}><Undo2 className="h-5 w-5" /> Annuler</Button>
              <Button type="button" variant="outline" className="h-14" disabled={!contour.length} onClick={() => setContour([])}><RotateCcw className="h-5 w-5" /> Effacer</Button>
              <Button type="button" className="h-14" disabled={contour.length < 3} onClick={() => setEtape("murs")} data-plan-fermer><Check className="h-5 w-5" /> Fermer</Button>
              <Button type="button" variant="ghost" className="col-span-3 h-14" onClick={() => { setEchelle(null); setPtsEchelle([]); setEtape("echelle"); }}>Refaire l&apos;échelle</Button>
            </div>
          )}

          {etape === "murs" && resultat && (
            <div className="space-y-2" data-plan-murs>
              <p className="text-center text-sm text-muted-foreground">{resultat.murs.length} murs · plancher {texteAire(resultat.aireMm2)} · cotes du plan, à vérifier au ruban</p>
              <Button type="button" variant="outline" className={cn("h-14 w-full text-base", redresser && "border-2 border-primary")} onClick={() => setRedresser((x) => !x)}>
                {redresser ? "✓ Plan redressé (numérisé de travers)" : "Plan numérisé de travers ? Le redresser"}
              </Button>
              {comparaison?.echelleDouteuse && (
                <p className="rounded-xl border border-warning-bord bg-warning-doux p-3 text-sm font-medium text-warning">
                  Toutes les cotes réelles diffèrent du plan d&apos;environ {Math.abs(comparaison.echelleDouteuse.pourcent)} % : l&apos;échelle du plan est sans doute fausse. Refaites l&apos;échelle sur une plus longue cote.
                </p>
              )}
              <ul className="divide-y rounded-xl border">
                {resultat.murs.map((m, i) => {
                  const l = comparaison?.lignes[i];
                  return (
                    <li key={i} className="flex min-h-14 items-center gap-2 px-3 py-2" data-plan-mur={i}>
                      <span className="w-8 font-bold text-primary">{i + 1}</span>
                      <span className="flex-1">
                        <span className="block text-lg font-semibold tabular-nums">{afficherMesure(m.longueurMm, unite)}</span>
                        {mursFiche?.[i] && <span className="text-xs text-muted-foreground">{mursFiche[i].nom}</span>}
                      </span>
                      {l && (
                        <span className={cn("text-right text-sm font-medium", COULEUR_VERDICT[l.verdict])} data-plan-verdict={l.verdict}>
                          {l.reelMm !== null ? `réel ${afficherMesure(l.reelMm, unite)}` : ""}
                          <span className="block">{LIBELLE_VERDICT[l.verdict]}{l.ecartMm ? ` (${l.ecartMm > 0 ? "+" : "−"}${afficherEcart(Math.abs(l.ecartMm), unite)})` : ""}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {mursFiche && !comparaison && mursFiche.some((m) => m.mm !== null) && (
                <p className="text-xs text-muted-foreground">Plan contre réel : la fiche a {mursFiche.length} murs, le contour tracé {resultat.murs.length}. Tracez le même nombre de murs, à partir du même coin, pour comparer.</p>
              )}
            </div>
          )}
        </>
      )}

      {pave && (
        <PaveMethode titre="Vraie longueur de la cote" unite={unite} surFermer={() => setPave(false)} surValider={(mm, source, texte) => { setPave(false); poserEchelle(mm, source, texte); }} />
      )}
      {echelle && etape !== "echelle" && ptsEchelle.length === 2 && (
        <p className="text-center text-xs text-muted-foreground">Échelle : la cote de {texteMm(Math.round(longueurMm(ptsEchelle[0], ptsEchelle[1], echelle)), unite)} sert de référence.</p>
      )}
    </CadreMethode>
  );
}

/** Fond du plan, zoom au pincement (ou à la molette), déplacement au doigt, toucher = un point. */
function Visionneuse({ fond, ptsEchelle, contour, ferme, surToucher }: { fond: Fond; ptsEchelle: Point[]; contour: Point[]; ferme: boolean; surToucher: (p: Point, k: number) => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const [vue, setVue] = useState({ k: 1, tx: 0, ty: 0 });
  const doigts = useRef(new Map<number, { x: number; y: number }>());
  const depart = useRef<{ vue: typeof vue; x: number; y: number; t: number; dist: number | null; milieu: { x: number; y: number } | null; bouge: boolean } | null>(null);

  // Le plan entier dans la fenêtre.
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const W = el.clientWidth || 360, H = el.clientHeight || 360;
    const k = Math.min(W / fond.l, H / fond.h);
    setVue({ k, tx: (W - fond.l * k) / 2, ty: (H - fond.h * k) / 2 });
  }, [fond]);

  const local = (e: { clientX: number; clientY: number }) => { const r = boite.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const borner = (k: number) => Math.min(40, Math.max(0.02, k));
  const commencer = () => {
    const d = [...doigts.current.values()];
    const deux = d.length >= 2;
    depart.current = {
      vue, x: d[0]?.x ?? 0, y: d[0]?.y ?? 0, t: Date.now(),
      dist: deux ? Math.hypot(d[1].x - d[0].x, d[1].y - d[0].y) : null,
      milieu: deux ? { x: (d[0].x + d[1].x) / 2, y: (d[0].y + d[1].y) / 2 } : null,
      bouge: depart.current?.bouge ?? false,
    };
  };

  return (
    <div ref={boite} className="relative h-[55dvh] w-full touch-none select-none overflow-hidden rounded-xl border bg-muted/30" data-plan-visionneuse
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        doigts.current.set(e.pointerId, local(e));
        commencer();
        // Premier doigt : un toucher tant qu'il ne bouge pas ; deuxième doigt : un pincement, jamais un toucher.
        if (depart.current) depart.current.bouge = doigts.current.size > 1;
      }}
      onPointerMove={(e) => {
        if (!doigts.current.has(e.pointerId) || !depart.current) return;
        doigts.current.set(e.pointerId, local(e));
        const d = [...doigts.current.values()];
        const s = depart.current;
        if (d.length >= 2 && s.dist && s.milieu) {
          const dist = Math.hypot(d[1].x - d[0].x, d[1].y - d[0].y);
          const milieu = { x: (d[0].x + d[1].x) / 2, y: (d[0].y + d[1].y) / 2 };
          const k = borner(s.vue.k * (dist / s.dist));
          const px = (s.milieu.x - s.vue.tx) / s.vue.k, py = (s.milieu.y - s.vue.ty) / s.vue.k;
          setVue({ k, tx: milieu.x - px * k, ty: milieu.y - py * k });
          s.bouge = true;
        } else if (d.length === 1) {
          const dx = d[0].x - s.x, dy = d[0].y - s.y;
          if (s.bouge || Math.hypot(dx, dy) > 8) { s.bouge = true; setVue({ ...s.vue, tx: s.vue.tx + dx, ty: s.vue.ty + dy }); }
        }
      }}
      onPointerUp={(e) => {
        const s = depart.current;
        const p = local(e);
        doigts.current.delete(e.pointerId);
        if (doigts.current.size > 0) { commencer(); if (depart.current) depart.current.bouge = true; return; }
        depart.current = null;
        if (s && !s.bouge && Date.now() - s.t < 800) surToucher([(p.x - vue.tx) / vue.k, (p.y - vue.ty) / vue.k], vue.k);
      }}
      onPointerCancel={(e) => { doigts.current.delete(e.pointerId); depart.current = null; }}
      onWheel={(e) => {
        const p = local(e);
        const k = borner(vue.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
        const px = (p.x - vue.tx) / vue.k, py = (p.y - vue.ty) / vue.k;
        setVue({ k, tx: p.x - px * k, ty: p.y - py * k });
      }}>
      <div className="absolute left-0 top-0" style={{ width: fond.l, height: fond.h, transform: `translate(${vue.tx}px, ${vue.ty}px) scale(${vue.k})`, transformOrigin: "0 0" }}>
        {fond.genre === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fond.url} width={fond.l} height={fond.h} alt="Plan importé" draggable={false} className="pointer-events-none max-w-none select-none" />
        ) : (
          <svg width={fond.l} height={fond.h} viewBox={`0 0 ${fond.l} ${fond.h}`} className="bg-card">
            {fond.traits.map((t, i) => <polyline key={i} points={t.map((p) => `${p[0]},${p[1]}`).join(" ")} fill="none" className="stroke-foreground" strokeWidth={1.2 / vue.k} />)}
          </svg>
        )}
        <svg width={fond.l} height={fond.h} viewBox={`0 0 ${fond.l} ${fond.h}`} className="pointer-events-none absolute inset-0" data-plan-trace>
          {ptsEchelle.length === 2 && <line x1={ptsEchelle[0][0]} y1={ptsEchelle[0][1]} x2={ptsEchelle[1][0]} y2={ptsEchelle[1][1]} className="stroke-warning" strokeWidth={4 / vue.k} />}
          {ptsEchelle.map((p, i) => <circle key={`e${i}`} cx={p[0]} cy={p[1]} r={8 / vue.k} className="fill-warning" />)}
          {contour.length >= 2 && (
            <polyline points={[...contour, ...(ferme ? [contour[0]] : [])].map((p) => `${p[0]},${p[1]}`).join(" ")} fill={ferme ? "currentColor" : "none"} fillOpacity={0.12}
              className="stroke-primary text-primary" strokeWidth={4 / vue.k} strokeLinejoin="round" />
          )}
          {contour.map((p, i) => (
            <g key={`c${i}`}>
              <circle cx={p[0]} cy={p[1]} r={(i === 0 ? 12 : 8) / vue.k} className={i === 0 ? "fill-primary/40 stroke-primary" : "fill-primary"} strokeWidth={3 / vue.k} />
              <text x={p[0] + 12 / vue.k} y={p[1] - 12 / vue.k} fontSize={18 / vue.k} className="fill-primary font-bold">{i + 1}</text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
