"use client";

/**
 * Éditeur du plan de maison (plan mesures-reekon, § 8) : on déplace les pièces au doigt ou à la souris
 * (aimantation en direct), on les tourne, on les retourne, on change d'étage, on bascule avant / après /
 * superposé, on lit les incohérences (portes, murs communs, chevauchements) et on exporte le SVG.
 * Le dessin vient de lib/fiches/maison/plan-etage-svg.ts (le même que l'export).
 * iPad : gros boutons (56 px), `touch-action: none` sur le plan seulement, rien au survol obligatoire.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type PointerEvent as EvPointeur } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, Copy, Download, FlipHorizontal2, FlipVertical2, Layers, Magnet, Maximize, Minus, PencilRuler, Plus,
  RotateCcw, RotateCw, Save, Trash2, TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { estExterieur, LIBELLE_TYPE_PIECE, TYPES_PIECE, type FicheSaisie, type TypePiece } from "@/lib/fiches/types";
import { CLE_UNITE_MEMORISEE, mmEnTexte, uniteDepuisMemoire, type UniteAffichage } from "@/lib/fiches/unites";
import {
  aimanter, analyserEtage, basculerMiroir, placerPiece, preparerPiece, tournerAutourDuCentre,
  type Constat, type PieceLocale, type PieceMaison, type PiecePlacee, type PlacementPiece,
} from "@/lib/fiches/maison/assemblage";
import { bilanAvantApresEtage, LIBELLE_MODE_VUE, type ModeVue } from "@/lib/fiches/maison/avant-apres";
import { cadreEtage, rendrePlanEtageSvg } from "@/lib/fiches/maison/plan-etage-svg";
import type { Bornes, Point } from "@/lib/fiches/maison/commun";
import type { EtageMaison } from "@/lib/fiches/maison/plan-maison";
import type { FicheCandidate, PieceDuPlan } from "@/lib/fiches/maison/donnees";
import {
  ajouterEtagePlan, ajouterPieceAuPlan, ajouterPieceNeuve, deplacerEtagePlan, deplacerPieceDuPlan, dupliquerFiche, enregistrerGabarit,
  reglerNordPlanMaison, renommerEtagePlan, renommerPlanMaison, retirerEtagePlan, retirerPieceDuPlan,
} from "../../maison-actions";

interface Props {
  plan: { id: string; nom: string; nordDeg: number | null; etages: EtageMaison[]; pieces: PieceDuPlan[] };
  candidates: FicheCandidate[];
  gabarits: { id: string; nom: string; type: TypePiece; nbMurs: number }[];
}

type Glisse =
  | { genre: "piece"; id: string; pointer: number; inv: DOMMatrix; depart: Point; placement0: PlacementPiece; fixes: PiecePlacee[]; bouge: boolean }
  | { genre: "vue"; pointer: number; inv: DOMMatrix; depart: Point; cadre0: Bornes };

const TYPES_INTERIEURS = TYPES_PIECE.filter((t) => !estExterieur(t));
const MODES: ModeVue[] = ["avant", "apres", "superpose"];
const GROS = "h-14 min-w-14 text-base";

const versPlan = (inv: DOMMatrix, x: number, y: number): Point => {
  const p = new DOMPoint(x, y).matrixTransform(inv);
  return [p.x, p.y];
};

function texteAire(mm2: number): string {
  return `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 }).format(mm2 / 1e6)} m² (${Math.round(mm2 / 92_903.04)} pi²)`;
}

const couleurGravite: Record<Constat["gravite"], string> = { erreur: "text-destructive", avertissement: "text-warning", info: "text-muted-foreground" };

export function EditeurPlanMaison({ plan, candidates, gabarits }: Props) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [nomPlan, setNomPlan] = useState(plan.nom);
  const [etages, setEtages] = useState<EtageMaison[]>(plan.etages);
  const [pieces, setPieces] = useState<PieceDuPlan[]>(plan.pieces);
  const [etageActif, setEtageActif] = useState<string>(plan.etages[0]?.id ?? "e1");
  const [mode, setMode] = useState<ModeVue>("superpose");
  const [unite, setUnite] = useState<UniteAffichage>("cm");
  const [aimant, setAimant] = useState(true);
  const [selection, setSelection] = useState<string | null>(null);
  const [cadre, setCadre] = useState<Bornes | null>(null);
  const [nord, setNord] = useState<string>(plan.nordDeg == null ? "" : String(plan.nordDeg));
  const [angleLibre, setAngleLibre] = useState("");
  const [nomEtage, setNomEtage] = useState("");
  const [nomGabarit, setNomGabarit] = useState("");
  const [ficheAAjouter, setFicheAAjouter] = useState("");
  const [typeNeuf, setTypeNeuf] = useState<TypePiece>("CHAMBRE");
  const [nomNeuf, setNomNeuf] = useState("");
  const [gabaritNeuf, setGabaritNeuf] = useState("");
  const conteneur = useRef<HTMLDivElement>(null);
  const glisse = useRef<Glisse | null>(null);

  // Données rafraîchies par le serveur (après un ajout, une duplication…) : on les reprend.
  useEffect(() => { setPieces(plan.pieces); setEtages(plan.etages); setNomPlan(plan.nom); }, [plan]);
  useEffect(() => { if (!etages.some((e) => e.id === etageActif)) setEtageActif(etages[0]?.id ?? "e1"); }, [etages, etageActif]);
  useEffect(() => {
    try { setUnite(uniteDepuisMemoire(localStorage.getItem(CLE_UNITE_MEMORISEE))); } catch { /* stockage indisponible : cm */ }
  }, []);
  const changerUnite = (u: UniteAffichage) => {
    setUnite(u);
    try { localStorage.setItem(CLE_UNITE_MEMORISEE, u); } catch { /* sans mémoire */ }
  };

  // Contour, murs et portes de chaque fiche : calculés une fois par saisie (pas à chaque mouvement).
  const cache = useRef(new WeakMap<FicheSaisie, PieceLocale>());
  const enMaison = useCallback((p: PieceDuPlan): PieceMaison => {
    let locale = cache.current.get(p.saisie);
    if (!locale) { locale = preparerPiece(p.saisie); cache.current.set(p.saisie, locale); }
    return { id: p.id, ficheId: p.ficheId, nom: p.nom, type: p.type, etageId: p.etageId, placement: p.placement, locale };
  }, []);

  const piecesEtage = useMemo(() => pieces.filter((p) => p.etageId === etageActif), [pieces, etageActif]);
  const analyse = useMemo(() => analyserEtage(piecesEtage.map(enMaison)), [piecesEtage, enMaison]);
  const bilanTravaux = useMemo(
    () => bilanAvantApresEtage(piecesEtage.map((p) => ({ pieceId: p.id, saisie: p.saisie })), analyse.communs, analyse.paires),
    [piecesEtage, analyse],
  );
  const etage = etages.find((e) => e.id === etageActif) ?? etages[0];
  const choisie = pieces.find((p) => p.id === selection) ?? null;

  // Cadre : recalculé quand on change d'étage ou sur « Tout voir », jamais pendant un glissement.
  useEffect(() => { setCadre(null); }, [etageActif]);
  const cadreVu = cadre ?? cadreEtage(analyse);
  const nordDeg = nord.trim() === "" ? null : Number(nord);

  const svg = useMemo(() => rendrePlanEtageSvg(analyse, {
    unite, mode, interactif: true, cadre: cadreVu, pieceSelectionnee: selection,
    nordDeg: nordDeg != null && Number.isFinite(nordDeg) ? nordDeg : null,
    marques: analyse.constats.filter((c) => c.lieu && c.gravite !== "info").map((c) => ({ lieu: c.lieu!, gravite: c.gravite })),
    titre: `${etage?.nom ?? ""} · ${LIBELLE_MODE_VUE[mode].toLowerCase()}`,
  }), [analyse, unite, mode, cadreVu, selection, nordDeg, etage]);

  // ── Enregistrement d'une pose ──
  const sauver = useCallback((p: PieceDuPlan, placement: PlacementPiece, etageId?: string) => {
    demarrer(async () => {
      const r = await deplacerPieceDuPlan(plan.id, p.ficheId, { ...placement, ...(etageId ? { etageId } : {}) });
      if (!r.ok) { toast.error(r.error ?? "Position non enregistrée."); router.refresh(); }
    });
  }, [plan.id, router]);

  const majPose = (id: string, placement: PlacementPiece, etageId?: string) =>
    setPieces((ps) => ps.map((p) => (p.id === id ? { ...p, placement, ...(etageId ? { etageId } : {}) } : p)));

  // ── Doigt / souris sur le plan ──
  const surAppui = (e: EvPointeur<HTMLDivElement>) => {
    const el = conteneur.current?.querySelector("svg");
    const ctm = el?.getScreenCTM();
    if (!el || !ctm || glisse.current) return;
    const inv = ctm.inverse();
    const depart = versPlan(inv, e.clientX, e.clientY);
    const cible = (e.target as Element).closest("[data-piece]");
    const id = cible?.getAttribute("data-piece") ?? null;
    conteneur.current?.setPointerCapture(e.pointerId);
    const p = id ? pieces.find((x) => x.id === id) : undefined;
    if (p) {
      setSelection(p.id);
      const fixes = piecesEtage.filter((x) => x.id !== p.id).map((x) => placerPiece(enMaison(x)));
      glisse.current = { genre: "piece", id: p.id, pointer: e.pointerId, inv, depart, placement0: p.placement, fixes, bouge: false };
    } else {
      glisse.current = { genre: "vue", pointer: e.pointerId, inv, depart, cadre0: cadreVu };
    }
  };

  const surMouvement = (e: EvPointeur<HTMLDivElement>) => {
    const g = glisse.current;
    if (!g || g.pointer !== e.pointerId) return;
    const q = versPlan(g.inv, e.clientX, e.clientY);
    const dx = q[0] - g.depart[0], dy = q[1] - g.depart[1];
    if (g.genre === "vue") {
      setCadre({ minX: g.cadre0.minX - dx, maxX: g.cadre0.maxX - dx, minY: g.cadre0.minY - dy, maxY: g.cadre0.maxY - dy });
      return;
    }
    if (!g.bouge && Math.hypot(dx, dy) < 15) return; // un simple toucher ne déplace rien
    g.bouge = true;
    if (!cadre) setCadre(cadreVu); // le cadre reste fixe pendant le glissement
    const p = pieces.find((x) => x.id === g.id);
    if (!p) return;
    let placement: PlacementPiece = { ...g.placement0, xMm: Math.round(g.placement0.xMm + dx), yMm: Math.round(g.placement0.yMm + dy) };
    if (aimant) placement = aimanter({ ...enMaison(p), placement }, g.fixes).placement;
    majPose(p.id, placement);
  };

  const surRelache = (e: EvPointeur<HTMLDivElement>) => {
    const g = glisse.current;
    if (!g || g.pointer !== e.pointerId) return;
    glisse.current = null;
    conteneur.current?.releasePointerCapture(e.pointerId);
    if (g.genre === "piece" && g.bouge) {
      const p = pieces.find((x) => x.id === g.id);
      if (p) sauver(p, p.placement);
    }
    if (g.genre === "vue" && Math.hypot(cadreVu.minX - g.cadre0.minX, cadreVu.minY - g.cadre0.minY) < 1) setSelection(null);
  };

  const zoomer = (f: number) => {
    const c = cadreVu;
    const cx = (c.minX + c.maxX) / 2, cy = (c.minY + c.maxY) / 2;
    const w = ((c.maxX - c.minX) * f) / 2, h = ((c.maxY - c.minY) * f) / 2;
    setCadre({ minX: cx - w, maxX: cx + w, minY: cy - h, maxY: cy + h });
  };

  // ── Actions sur la pièce choisie ──
  const transformerChoisie = (f: (p: PieceMaison) => PlacementPiece) => {
    if (!choisie) return;
    const placement = f(enMaison(choisie));
    majPose(choisie.id, placement);
    sauver(choisie, placement);
  };
  const tourner = (deg: number) => transformerChoisie((p) => tournerAutourDuCentre(p, p.placement.rotationDeg + deg));
  const appliquerAngle = () => {
    const a = Number(angleLibre.replace(",", "."));
    if (!Number.isFinite(a)) { toast.error("Angle invalide."); return; }
    transformerChoisie((p) => tournerAutourDuCentre(p, a));
  };
  const coller = () => {
    if (!choisie) return;
    const fixes = piecesEtage.filter((x) => x.id !== choisie.id).map((x) => placerPiece(enMaison(x)));
    const r = aimanter(enMaison(choisie), fixes);
    if (!r.colles.length) { toast.info("Aucun mur assez proche pour coller la pièce."); return; }
    majPose(choisie.id, r.placement);
    sauver(choisie, r.placement);
  };
  const changerEtage = (etageId: string) => {
    if (!choisie || etageId === choisie.etageId) return;
    majPose(choisie.id, choisie.placement, etageId);
    sauver(choisie, choisie.placement, etageId);
    setSelection(null);
    toast.success(`« ${choisie.nom} » déplacée à l'étage « ${etages.find((e) => e.id === etageId)?.nom ?? ""} ».`);
  };
  const retirer = () => {
    if (!choisie) return;
    demarrer(async () => {
      const r = await retirerPieceDuPlan(plan.id, choisie.ficheId);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setPieces((ps) => ps.filter((p) => p.id !== choisie.id));
      setSelection(null);
      toast.success("Pièce retirée du plan (sa fiche reste).");
      router.refresh();
    });
  };
  const dupliquer = (miroir: "gauche-droite" | "haut-bas" | null) => {
    if (!choisie) return;
    demarrer(async () => {
      const r = await dupliquerFiche(choisie.ficheId, { miroir, planId: plan.id, etageId: choisie.etageId });
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(miroir ? "Copie en miroir créée et posée sur le plan." : "Copie créée et posée sur le plan.");
      for (const a of r.avertissements ?? []) toast.warning(a);
      router.refresh();
    });
  };
  const sauverGabarit = () => {
    if (!choisie) return;
    const nom = nomGabarit.trim() || choisie.nom;
    demarrer(async () => {
      const r = await enregistrerGabarit(choisie.ficheId, nom);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setNomGabarit("");
      toast.success(`Gabarit « ${nom} » enregistré (sans client, sans photo, sans notes).`);
      router.refresh();
    });
  };

  // ── Ajouts ──
  const poserExistante = () => {
    if (!ficheAAjouter) return;
    demarrer(async () => {
      const r = await ajouterPieceAuPlan(plan.id, ficheAAjouter, etageActif, null);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setFicheAAjouter("");
      router.refresh();
    });
  };
  const creerNeuve = () => {
    demarrer(async () => {
      const r = await ajouterPieceNeuve(plan.id, etageActif, { type: typeNeuf, nom: nomNeuf.trim() || null, gabaritId: gabaritNeuf || null });
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setNomNeuf("");
      setGabaritNeuf("");
      toast.success("Pièce créée et posée. Ouvrez son croquis pour la mesurer.");
      router.refresh();
    });
  };

  // ── Étages, plan ──
  const opEtage = (f: () => Promise<{ ok: boolean; error?: string; etages?: EtageMaison[]; etageId?: string }>) => {
    demarrer(async () => {
      const r = await f();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      if (r.etages) setEtages(r.etages);
      if (r.etageId) setEtageActif(r.etageId);
      setNomEtage("");
    });
  };
  const renommerPlan = () => {
    demarrer(async () => {
      const r = await renommerPlanMaison(plan.id, nomPlan);
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else { toast.success("Plan renommé."); router.refresh(); }
    });
  };
  const reglerNord = (valeur: number | null) => {
    demarrer(async () => {
      const r = await reglerNordPlanMaison(plan.id, valeur);
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else setNord(valeur == null ? "" : String(valeur));
    });
  };

  const exporter = () => {
    const contenu = rendrePlanEtageSvg(analyse, {
      unite, mode, nordDeg: nordDeg != null && Number.isFinite(nordDeg) ? nordDeg : null,
      titre: `${nomPlan} — ${etage?.nom ?? ""} (${LIBELLE_MODE_VUE[mode].toLowerCase()})`,
    });
    const url = URL.createObjectURL(new Blob([contenu], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    const nomFichier = `${nomPlan}-${etage?.nom ?? "etage"}-${mode}`.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "-").toLowerCase();
    a.href = url;
    a.download = `${nomFichier}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const b = analyse.bilan;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]" data-plan-maison>
      <div className="space-y-3">
        {/* Étages */}
        <div className="flex flex-wrap items-center gap-2" data-etages>
          <Layers className="h-5 w-5 text-primary" aria-hidden />
          {etages.map((e) => (
            <Button key={e.id} type="button" variant={e.id === etageActif ? "default" : "outline"} className={GROS} onClick={() => { setEtageActif(e.id); setSelection(null); }}>
              {e.nom} <span className="text-xs opacity-75">({pieces.filter((p) => p.etageId === e.id).length})</span>
            </Button>
          ))}
          <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => opEtage(() => ajouterEtagePlan(plan.id, null))}>
            <Plus /> Étage
          </Button>
        </div>

        {/* Vue */}
        <div className="flex flex-wrap items-center gap-2" data-vue>
          <div className="flex rounded-full border p-1" role="group" aria-label="Vue des travaux">
            {MODES.map((m) => (
              <Button key={m} type="button" variant={mode === m ? "default" : "ghost"} className="h-12 text-base" onClick={() => setMode(m)}>{LIBELLE_MODE_VUE[m]}</Button>
            ))}
          </div>
          <Button type="button" variant={aimant ? "default" : "outline"} className={GROS} onClick={() => setAimant((v) => !v)} aria-pressed={aimant}>
            <Magnet /> Aimant {aimant ? "actif" : "coupé"}
          </Button>
          <div className="flex rounded-full border p-1" role="group" aria-label="Unité">
            {(["cm", "po"] as const).map((u) => (
              <Button key={u} type="button" variant={unite === u ? "default" : "ghost"} className="h-12 text-base" onClick={() => changerUnite(u)}>{u === "cm" ? "cm / m" : "po / pi"}</Button>
            ))}
          </div>
          <Button type="button" variant="outline" className={GROS} onClick={() => zoomer(0.8)} aria-label="Agrandir"><Plus /></Button>
          <Button type="button" variant="outline" className={GROS} onClick={() => zoomer(1.25)} aria-label="Réduire"><Minus /></Button>
          <Button type="button" variant="outline" className={GROS} onClick={() => setCadre(null)}><Maximize /> Tout voir</Button>
          <Button type="button" variant="outline" className={GROS} onClick={exporter}><Download /> Export SVG</Button>
        </div>

        {/* Plan */}
        <div
          ref={conteneur}
          className="relative h-[62vh] min-h-[420px] w-full overflow-hidden rounded-xl border bg-background select-none [&>svg]:h-full [&>svg]:w-full"
          style={{ touchAction: "none" }}
          onPointerDown={surAppui}
          onPointerMove={surMouvement}
          onPointerUp={surRelache}
          onPointerCancel={surRelache}
          data-plan-etage
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        {!piecesEtage.length && (
          <p className="text-sm text-muted-foreground">Aucune pièce sur cet étage. Ajoutez une pièce déjà mesurée ou une pièce neuve (panneau de droite).</p>
        )}

        {/* Pièce choisie */}
        {choisie && (
          <div className="space-y-3 rounded-xl border p-3" data-piece-choisie>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-semibold">{choisie.nom} <span className="font-normal text-muted-foreground">· {LIBELLE_TYPE_PIECE[choisie.type] ?? "Pièce"} · {Math.round(choisie.placement.rotationDeg)}°{choisie.placement.miroir ? " · miroir" : ""}</span></p>
              <div className="flex flex-wrap gap-2">
                <Button asChild className={GROS}><Link href={`/fiches/${choisie.ficheId}/croquis`}><PencilRuler /> Ouvrir le croquis</Link></Button>
                <Button asChild variant="outline" className={GROS}><Link href={`/fiches/${choisie.ficheId}`}>Fiche</Link></Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className={GROS} onClick={() => tourner(-90)}><RotateCcw /> 90°</Button>
              <Button type="button" variant="outline" className={GROS} onClick={() => tourner(90)}><RotateCw /> 90°</Button>
              <Button type="button" variant="outline" className={GROS} onClick={() => transformerChoisie(basculerMiroir)}><FlipHorizontal2 /> Miroir</Button>
              <Button type="button" variant="outline" className={GROS} onClick={coller}><Magnet /> Coller</Button>
              <div className="flex items-center gap-2">
                <Input inputMode="decimal" className="h-14 w-24 text-base" placeholder="Angle" value={angleLibre} onChange={(e) => setAngleLibre(e.target.value)} aria-label="Angle en degrés" />
                <Button type="button" variant="outline" className={GROS} onClick={appliquerAngle}>Appliquer</Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm">
                Étage
                <select className="h-14 rounded-md border bg-background px-3 text-base" value={choisie.etageId} onChange={(e) => changerEtage(e.target.value)}>
                  {etages.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
                </select>
              </label>
              <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => dupliquer(null)}><Copy /> Dupliquer</Button>
              <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => dupliquer("gauche-droite")}><FlipHorizontal2 /> Copie miroir ↔</Button>
              <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => dupliquer("haut-bas")}><FlipVertical2 /> Copie miroir ↕</Button>
              <Button type="button" variant="outline" className={cn(GROS, "text-destructive")} disabled={enCours} onClick={retirer}><Trash2 /> Retirer du plan</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input className="h-14 max-w-xs text-base" placeholder={`Nom du gabarit (${choisie.nom})`} value={nomGabarit} onChange={(e) => setNomGabarit(e.target.value)} />
              <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={sauverGabarit}><Save /> Enregistrer comme gabarit</Button>
            </div>
          </div>
        )}
      </div>

      {/* Panneau de droite */}
      <aside className="space-y-4">
        <section className="space-y-2 rounded-xl border p-3" data-bilan>
          <h2 className="text-base font-semibold">Bilan · {etage?.nom}</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Pièces</dt><dd className="tabular-nums">{b.nbPieces}</dd>
            <dt className="text-muted-foreground">Aire des pièces</dt><dd className="tabular-nums">{texteAire(b.aireMm2)}</dd>
            <dt className="text-muted-foreground">Emprise (approx.)</dt><dd className="tabular-nums">{texteAire(b.empriseMm2)}</dd>
            <dt className="text-muted-foreground">Périmètre ext. (approx.)</dt><dd className="tabular-nums">{mmEnTexte(b.perimetreExterieurMm, unite)}</dd>
            <dt className="text-muted-foreground">Hors tout</dt><dd className="tabular-nums">{mmEnTexte(b.rectangle.largeurMm, unite)} × {mmEnTexte(b.rectangle.profondeurMm, unite)}</dd>
          </dl>
          <h3 className="pt-1 text-sm font-semibold">Travaux</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-destructive">Murs à démolir</dt><dd className="tabular-nums">{bilanTravaux.demoliPiLin} pi lin.</dd>
            <dt className="text-success">Murs à construire</dt><dd className="tabular-nums">{bilanTravaux.construitPiLin} pi lin.</dd>
            <dt className="text-muted-foreground">Ouvertures créées</dt><dd className="tabular-nums">{bilanTravaux.ouverturesCreees.length}</dd>
            <dt className="text-muted-foreground">Ouvertures fermées</dt><dd className="tabular-nums">{bilanTravaux.ouverturesFermees.length}</dd>
          </dl>
          {bilanTravaux.longueursInconnues > 0 && <p className="text-xs text-warning">{bilanTravaux.longueursInconnues} mur(s) à démolir ou à construire pas encore mesuré(s) : pas comptés.</p>}
        </section>

        <section className="space-y-2 rounded-xl border p-3" data-constats>
          <h2 className="flex items-center gap-2 text-base font-semibold"><TriangleAlert className="h-4 w-4 text-warning" /> Incohérences ({analyse.constats.length})</h2>
          {analyse.constats.length === 0 ? (
            <p className="text-sm text-muted-foreground">Rien à signaler : murs communs et portes concordent.</p>
          ) : (
            <ul className="space-y-1">
              {analyse.constats.map((c, i) => (
                <li key={i}>
                  <button type="button" className={cn("min-h-14 w-full rounded-md px-2 py-1 text-left text-sm hover:bg-accent/10", couleurGravite[c.gravite])} onClick={() => setSelection(c.pieces[0] ?? null)}>
                    {c.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Murs communs : {analyse.communs.length} ({analyse.communs.map((c) => mmEnTexte(c.longueurMm, unite)).join(", ") || "aucun"}).
          </p>
        </section>

        <section className="space-y-2 rounded-xl border p-3" data-ajout>
          <h2 className="text-base font-semibold">Ajouter une pièce à « {etage?.nom} »</h2>
          {candidates.length > 0 && (
            <div className="flex flex-col gap-2">
              <select className="h-14 rounded-md border bg-background px-3 text-base" value={ficheAAjouter} onChange={(e) => setFicheAAjouter(e.target.value)} aria-label="Pièce déjà mesurée">
                <option value="">Pièce déjà mesurée…</option>
                {candidates.map((f) => <option key={f.id} value={f.id}>{f.nom} · {LIBELLE_TYPE_PIECE[f.type] ?? "Pièce"}{f.nbMurs ? "" : " (sans murs)"}</option>)}
              </select>
              <Button type="button" className={GROS} disabled={!ficheAAjouter || enCours} onClick={poserExistante}><Plus /> Poser sur le plan</Button>
            </div>
          )}
          <div className="flex flex-col gap-2 border-t pt-2">
            <select className="h-14 rounded-md border bg-background px-3 text-base" value={typeNeuf} onChange={(e) => setTypeNeuf(e.target.value as TypePiece)} aria-label="Type de la pièce neuve" disabled={!!gabaritNeuf}>
              {TYPES_INTERIEURS.map((t) => <option key={t} value={t}>{LIBELLE_TYPE_PIECE[t]}</option>)}
            </select>
            {gabarits.length > 0 && (
              <select className="h-14 rounded-md border bg-background px-3 text-base" value={gabaritNeuf} onChange={(e) => setGabaritNeuf(e.target.value)} aria-label="Partir d'un gabarit">
                <option value="">Sans gabarit (4 murs à mesurer)</option>
                {gabarits.map((g) => <option key={g.id} value={g.id}>Gabarit : {g.nom} · {LIBELLE_TYPE_PIECE[g.type] ?? "Pièce"}</option>)}
              </select>
            )}
            <Input className="h-14 text-base" placeholder="Nom (facultatif)" value={nomNeuf} onChange={(e) => setNomNeuf(e.target.value)} />
            <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={creerNeuve}><Plus /> Créer une pièce neuve</Button>
          </div>
        </section>

        <section className="space-y-2 rounded-xl border p-3" data-reglages>
          <h2 className="text-base font-semibold">Plan et étages</h2>
          <div className="flex gap-2">
            <Input className="h-14 text-base" value={nomPlan} onChange={(e) => setNomPlan(e.target.value)} aria-label="Nom du plan" />
            <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={renommerPlan}>Renommer</Button>
          </div>
          <div className="flex gap-2">
            <Input className="h-14 text-base" placeholder={`Nom de « ${etage?.nom ?? ""} »`} value={nomEtage} onChange={(e) => setNomEtage(e.target.value)} />
            <Button type="button" variant="outline" className={GROS} disabled={enCours || !nomEtage.trim()} onClick={() => opEtage(() => renommerEtagePlan(plan.id, etageActif, nomEtage))}>Renommer l&apos;étage</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => opEtage(() => deplacerEtagePlan(plan.id, etageActif, -1))} aria-label="Étage plus tôt dans la liste"><ArrowLeft /></Button>
            <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => opEtage(() => deplacerEtagePlan(plan.id, etageActif, 1))} aria-label="Étage plus loin dans la liste"><ArrowRight /></Button>
            <Button type="button" variant="outline" className={cn(GROS, "text-destructive")} disabled={enCours || etages.length <= 1 || piecesEtage.length > 0} onClick={() => opEtage(() => retirerEtagePlan(plan.id, etageActif))}><Trash2 /> Retirer l&apos;étage vide</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input inputMode="decimal" className="h-14 w-28 text-base" placeholder="Nord (°)" value={nord} onChange={(e) => setNord(e.target.value)} aria-label="Angle du nord en degrés, 0 = haut de la page" />
            <Button type="button" variant="outline" className={GROS} disabled={enCours} onClick={() => { const v = Number(nord.replace(",", ".")); if (nord.trim() === "" || !Number.isFinite(v)) { toast.error("Angle invalide."); return; } reglerNord(v); }}>Régler le nord</Button>
            <Button type="button" variant="ghost" className={GROS} disabled={enCours} onClick={() => reglerNord(null)}>Sans nord</Button>
          </div>
        </section>
      </aside>
    </div>
  );
}
