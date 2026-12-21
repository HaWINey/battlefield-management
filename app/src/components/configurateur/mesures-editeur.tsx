"use client";

/**
 * Onglet « Mesures » de l'éditeur (équipe seulement) : on touche un élément dans la 3D ou on le choisit dans la
 * liste, on tape ses mesures en pieds-pouces (36, 3'6", 3 pi 6 po, 42.5) ou on le fait glisser (module ou ouverture
 * le long de son mur, îlot dans le plan, aimanté aux voisins, aux coins et au pouce). Aperçu en direct dans la 3D,
 * scène en mémoire seulement ; « Enregistrer » passe par configurateur_modifier (opérations existantes + mur.longueur)
 * et crée la version N+1 avec un résumé lisible. Le formulaire et le glisser écrivent les mêmes champs.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import type { Glisseur, MoteurConfigurateur, Pioche } from "@/lib/configurateur-3d/rendu/moteur";
import {
  aimanter, apercuOperations, axeDuMur, champsDe, cibleDePioche, cleCible, contourCible, distancesSurMur, libelleCible, lirePiPo, listeCibles,
  operationsDe, piPo, poTexte, resumerErreurs, texteDistances, trouverModule, voisinsOuverture, voisinsSurMur,
  type Champ, type CleChamp, type Cible, type Cote, type Intervalle, type Saisies,
} from "@/lib/configurateur-3d/scene/mesures";
import { appliquerOperations, type Operation } from "@/lib/configurateur-3d/scene/operations";
import type { Choix, ConfigScene } from "@/lib/configurateur-3d/scene/schema";

interface Etape { cle: string; operations: Operation[]; resume: string[] }

/** Texte d'un champ (pouces, fraction au 1/16). */
const texteChamp = (v: number) => poTexte(v).replace(/ po$/, "");

function lireChamp(c: Champ, t: string): number | "plafond" | null {
  if (c.plafondPermis && /^\s*plafond\s*$/i.test(t)) return "plafond";
  return lirePiPo(t);
}

interface Glisse {
  cible: Cible;
  /** Le long d'un mur : axe, décalage du point saisi, largeur, voisins ; libre : point de départ. */
  axe?: { de: [number, number]; u: [number, number]; n: [number, number]; L: number };
  h: number;
  decalage?: number;
  largeur?: number;
  voisins?: Intervalle[];
  depart?: { px: number; py: number; x: number; y: number };
  t?: number;
}

export function useMesures(o: { scene: ConfigScene; choix: Choix; moteur: () => MoteurConfigurateur | null; actif: boolean }) {
  const [etapes, setEtapes] = useState<Etape[]>([]);
  const [cible, setCible] = useState<Cible | null>(null);
  const [saisies, setSaisies] = useState<Partial<Record<CleChamp, string>>>({});
  const [etiquette, setEtiquette] = useState<Cote | null>(null);

  // nouvelle version enregistrée (ou autre version) : on repart de la scène reçue
  useEffect(() => { setEtapes([]); setSaisies({}); setEtiquette(null); }, [o.scene]);

  /** Scène après les étapes déjà retenues (base du formulaire courant). */
  const base = useMemo(() => {
    const ops = etapes.flatMap((e) => e.operations);
    if (!ops.length) return o.scene;
    try { return appliquerOperations(o.scene, ops).scene as ConfigScene; } catch { return o.scene; }
  }, [o.scene, etapes]);

  const champs = useMemo(() => (cible ? champsDe(base, o.choix, cible) : []), [base, o.choix, cible]);
  const lus = useMemo(() => {
    const v: Saisies = {};
    const illisibles: CleChamp[] = [];
    for (const c of champs) {
      const t = saisies[c.cle];
      if (t === undefined) continue;
      const x = lireChamp(c, t);
      if (x === null) illisibles.push(c.cle); else v[c.cle] = x;
    }
    return { v, illisibles };
  }, [champs, saisies]);
  const courant = useMemo(() => (cible ? operationsDe(base, o.choix, cible, lus.v) : { operations: [], resume: [] }), [base, o.choix, cible, lus]);
  const toutes = useMemo(() => [...etapes.flatMap((e) => e.operations), ...courant.operations], [etapes, courant]);
  const resume = useMemo(() => [...etapes.flatMap((e) => e.resume), ...courant.resume], [etapes, courant]);
  const apercu = useMemo(() => apercuOperations(o.scene, toutes), [o.scene, toutes]);
  /** Scène montrée : l'aperçu, ou la dernière scène construisible si la saisie casse la scène. */
  const derniere = useRef<ConfigScene>(o.scene);
  const sceneMontree = useMemo(() => {
    if (!toutes.length) { derniere.current = o.scene; return o.scene; }
    if (apercu.scene) derniere.current = apercu.scene;
    return derniere.current;
  }, [toutes, apercu, o.scene]);

  /** Choisit un élément : le formulaire en cours devient une étape (s'il change quelque chose). */
  const choisir = useCallback((c: Cible | null) => {
    if (cible && c && cleCible(c) === cleCible(cible)) return;
    if (cible && courant.operations.length && !lus.illisibles.length) setEtapes((l) => [...l, { cle: cleCible(cible), ...courant }]);
    setCible(c); setSaisies({}); setEtiquette(null);
  }, [cible, courant, lus.illisibles.length]);

  const valeur = (k: CleChamp): string => saisies[k] ?? texteChamp(champs.find((c) => c.cle === k)?.valeur ?? 0);
  const ecrire = (k: CleChamp, t: string) => setSaisies((s) => (s[k] === t ? s : { ...s, [k]: t }));
  const pousser = (k: CleChamp, d: number) => {
    const c = champs.find((x) => x.cle === k);
    if (!c) return;
    const x = lireChamp(c, valeur(k));
    ecrire(k, texteChamp((typeof x === "number" ? x : c.valeur) + d));
  };
  const annuler = () => { setEtapes([]); setSaisies({}); setEtiquette(null); };

  // ---------------------------------------------------------------- glisser-déposer
  const etat = useRef({ base, choix: o.choix, champs, choisir, actif: o.actif, valeur });
  etat.current = { base, choix: o.choix, champs, choisir, actif: o.actif, valeur };
  const glisse = useRef<Glisse | null>(null);

  const glisseur = useMemo<Glisseur>(() => ({
    saisir(p: Pioche, e: PointerEvent) {
      const { base: sc, choix, actif } = etat.current;
      if (!actif) return false;
      const c = cibleDePioche(sc, p);
      if (!c || c.genre === "mur" || c.genre === "plafond") return false;
      const m = o.moteur();
      if (!m) return false;
      etat.current.choisir(c);
      if (c.genre === "ouverture") {
        const axe = axeDuMur(sc, c.mur);
        const ouv = axe && sc.murs.concat(sc.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))).find((x) => x.id === c.mur)?.ouvertures?.[c.index];
        if (!axe || !ouv) return false;
        const s = m.abscisseSurAxe(e.clientX, e.clientY, axe.de, axe.u, p.point[2]);
        if (s === null) return false;
        glisse.current = { cible: c, axe, h: p.point[2], decalage: s - ouv.debut, largeur: ouv.largeur, voisins: voisinsOuverture(sc, c.mur, c.index) };
        return true;
      }
      if (c.genre === "objet") {
        // un seul tabouret / luminaire : glissé librement dans le plan (sa position dans la rangée)
        const q = ((trouverModule(sc, choix, c.id) as unknown as { positions?: [number, number][] } | null)?.positions ?? [])[c.index];
        const pt = q && m.pointPlan(e.clientX, e.clientY, p.point[2]);
        if (!q || !pt) return false;
        glisse.current = { cible: c, h: p.point[2], depart: { px: pt[0], py: pt[1], x: q[0], y: q[1] } };
        return true;
      }
      const mod = trouverModule(sc, choix, c.id);
      if (!mod) return false;
      const r = mod as unknown as Record<string, unknown>;
      // armoire de coin : ancrée au coin, on la mesure par ses champs (pas de glisser)
      if (mod.type === "armoireCoin") return false;
      if (typeof r.mur === "string") {
        const axe = axeDuMur(sc, r.mur);
        if (!axe) return false;
        const s = m.abscisseSurAxe(e.clientX, e.clientY, axe.de, axe.u, p.point[2]);
        if (s === null) return false;
        const t = ((r.decalage as number | undefined) ?? 0) + 2;
        glisse.current = { cible: c, axe, h: p.point[2], decalage: s - (r.de as number), largeur: (r.a as number) - (r.de as number), voisins: voisinsSurMur(sc, choix, r.mur, c.id), t };
        return true;
      }
      if (typeof r.x === "number" && typeof r.y === "number") {
        const pt = m.pointPlan(e.clientX, e.clientY, p.point[2]);
        if (!pt) return false;
        glisse.current = { cible: c, h: p.point[2], depart: { px: pt[0], py: pt[1], x: r.x, y: r.y as number } };
        return true;
      }
      return false;
    },
    bouger(e: PointerEvent) {
      const g = glisse.current, m = o.moteur();
      if (!g || !m) return;
      if (g.axe && g.decalage !== undefined && g.largeur !== undefined) {
        const s = m.abscisseSurAxe(e.clientX, e.clientY, g.axe.de, g.axe.u, g.h);
        if (s === null) return;
        const { de } = aimanter(s - g.decalage, g.largeur, g.axe.L, g.voisins ?? []);
        setSaisies((x) => { const t = texteChamp(de); return x.position === t ? x : { ...x, position: t }; });
        const d = distancesSurMur(de, g.largeur, g.axe.L, g.voisins ?? []);
        const z = g.h;
        const pt = (sv: number): [number, number, number] => [g.axe!.de[0] + g.axe!.u[0] * sv + g.axe!.n[0] * (g.t ?? 2), g.axe!.de[1] + g.axe!.u[1] * sv + g.axe!.n[1] * (g.t ?? 2), z];
        setEtiquette({ a: pt(de), b: pt(de + g.largeur), texte: texteDistances(d), genre: "glisse", erreur: !!d.chevauche || d.coinGauche < -0.01 || d.coinDroit < -0.01 });
      } else if (g.depart) {
        const pt = m.pointPlan(e.clientX, e.clientY, g.h);
        if (!pt) return;
        const x = Math.round(g.depart.x + pt[0] - g.depart.px), y = Math.round(g.depart.y + pt[1] - g.depart.py);
        setSaisies((s) => (s.x === String(x) && s.y === String(y) ? s : { ...s, x: String(x), y: String(y) }));
        setEtiquette({ a: [x, y, g.h + 4], b: [x, y, g.h + 4], texte: `x ${piPo(x)} · y ${piPo(y)}`, genre: "glisse" });
      }
    },
    lacher() { glisse.current = null; setEtiquette(null); },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Contour de l'élément choisi + cote du glisser (dessinés par-dessus la 3D). */
  const supplement = useMemo<Cote[]>(() => {
    if (!o.actif) return [];
    const c = contourCible(sceneMontree, o.choix, cible);
    return etiquette ? [...c, etiquette] : c;
  }, [o.actif, sceneMontree, o.choix, cible, etiquette]);

  return {
    scene: sceneMontree, apercu, toutes, resume, cible, champs, valeur, ecrire, pousser, choisir, annuler, glisseur, supplement,
    illisibles: lus.illisibles, liste: useMemo(() => listeCibles(base, o.choix), [base, o.choix]), base,
    aDesChangements: toutes.length > 0,
  };
}

export type Mesures = ReturnType<typeof useMesures>;

/** Barre d'aperçu (au-dessus de la 3D, visible dans tous les onglets tant que rien n'est enregistré). */
export function BarreApercu({ m, version, enCours, onEnregistrer }: { m: Mesures; version: number; enCours: boolean; onEnregistrer: () => void }) {
  if (!m.aDesChangements && !m.illisibles.length) return null;
  const erreurs = resumerErreurs(m.apercu.erreurs);
  const avert = resumerErreurs(m.apercu.avertissements, 2);
  const bloque = !!erreurs.length || !!m.illisibles.length || !m.toutes.length;
  return (
    <div className="absolute inset-x-2 bottom-10 z-10 flex max-h-[40%] flex-col gap-2 rounded-lg border bg-card/95 p-3 text-card-foreground shadow-lg backdrop-blur sm:flex-row sm:items-start" data-barre-apercu>
      <div className="min-w-0 flex-1 space-y-1 overflow-auto text-xs">
        <p className="text-sm font-semibold">Aperçu non enregistré</p>
        <ul className="space-y-0.5">{m.resume.map((r, i) => <li key={i}>{r}</li>)}</ul>
        {m.illisibles.length > 0 && <p className="text-destructive">Mesure illisible : tapez 36, 3&apos;6&quot;, 3 pi 6 po ou 42.5.</p>}
        {erreurs.map((e, i) => <p key={i} className="font-medium text-destructive" data-erreur-mesure>{e}</p>)}
        {avert.map((e, i) => <p key={i} className="text-warning">{e}</p>)}
      </div>
      <div className="flex shrink-0 gap-2 sm:flex-col sm:items-stretch">
        <Button size="sm" disabled={enCours || bloque} onClick={onEnregistrer}>Enregistrer (version {version + 1})</Button>
        <Button size="sm" variant="outline" disabled={enCours} onClick={m.annuler}>Annuler</Button>
      </div>
    </div>
  );
}

const DIMENSIONS: CleChamp[] = ["plafond", "longueur", "largeur", "hauteur", "profondeur", "debord", "debordLateral"];
const POSITION: CleChamp[] = ["position", "x", "y", "z"];

/** Une ligne de champ : libellé à gauche ; champ avec −1 / +1 ; équivalent pi-po en gris dessous. */
function LigneChamp({ m, c }: { m: Mesures; c: Champ }) {
  const t = m.valeur(c.cle);
  const lu = lirePiPo(t);
  const mal = m.illisibles.includes(c.cle);
  const id = `mesure-${c.cle}`;
  const equivalent = mal ? "Mesure illisible" : lu !== null ? piPo(lu) : /plafond/i.test(t) ? "Jusqu'au plafond" : "";
  return (
    <div className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5">
      <Label htmlFor={id} className="pt-2 text-xs font-medium leading-snug text-muted-foreground" title={c.aide}>{c.libelle}</Label>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <Button type="button" size="sm" variant="outline" className="h-8 w-9 shrink-0 px-0" aria-label={`${c.libelle} : 1 po de moins`} onClick={() => m.pousser(c.cle, -1)}>−1</Button>
          <Input id={id} className={`h-8 min-w-0 text-center tabular-nums ${mal ? "border-destructive focus-visible:ring-destructive" : ""}`} value={t} inputMode="decimal"
            data-champ={c.cle} aria-invalid={mal || undefined} onChange={(e) => m.ecrire(c.cle, e.target.value)}
            onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); m.pousser(c.cle, (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 0.125 : 1)); } }} />
          <Button type="button" size="sm" variant="outline" className="h-8 w-9 shrink-0 px-0" aria-label={`${c.libelle} : 1 po de plus`} onClick={() => m.pousser(c.cle, 1)}>+1</Button>
        </div>
        <p className={`mt-0.5 text-center text-xs ${mal ? "text-destructive" : "text-muted-foreground"}`}>{equivalent || "\u00a0"}</p>
      </div>
    </div>
  );
}

function Groupe({ titre, m, champs }: { titre: string; m: Mesures; champs: Champ[] }) {
  if (!champs.length) return null;
  return (
    <section className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titre}</h4>
      <div className="space-y-2">{champs.map((c) => <LigneChamp key={c.cle} m={m} c={c} />)}</div>
    </section>
  );
}

/** Panneau de l'onglet Mesures. */
export function PanneauMesures({ m, scene }: { m: Mesures; scene: ConfigScene }) {
  const options = useMemo(() => m.liste.map((e) => ({ valeur: cleCible(e.cible), libelle: e.libelle, detail: e.groupe })), [m.liste]);
  const aideMur = m.cible?.genre === "mur" ? m.champs.find((c) => c.cle === "longueur")?.aide : undefined;
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Élément à mesurer</Label>
        <ListeCherchable options={options} value={m.cible ? cleCible(m.cible) : ""} aria-label="Élément à mesurer" placeholder="Touchez un élément dans la 3D ou cherchez-le"
          onChange={(v) => m.choisir(m.liste.find((x) => cleCible(x.cible) === v)?.cible ?? null)} />
      </div>
      {m.cible ? (
        <div className="space-y-4 rounded-lg border bg-card p-3" data-formulaire-mesures>
          <p className="text-sm font-semibold leading-snug">{libelleCible(m.base, m.cible)}</p>
          {aideMur && <p className="text-xs text-muted-foreground">{aideMur}</p>}
          <Groupe titre="Dimensions" m={m} champs={m.champs.filter((c) => DIMENSIONS.includes(c.cle))} />
          <Groupe titre="Position" m={m} champs={m.champs.filter((c) => POSITION.includes(c.cle))} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Touchez une armoire, un mur, une fenêtre, l&apos;îlot, un tabouret ou un luminaire dans la 3D.</p>
      )}
      <details className="rounded-md border px-3 py-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">Comment faire</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>Saisie : 36, 3&apos;6&quot;, 3 pi 6 po, 42.5 ou 42 1/2. Flèches du clavier : ±1 po (Maj : ±1/8 po).</li>
          <li>Position : depuis le coin gauche du mur, vu de la pièce. Hauteur des hauts : « plafond » accepté.</li>
          <li>Glissez une armoire ou une ouverture le long de son mur, l&apos;îlot sur le plancher : aimanté aux voisins, aux coins et au pouce. Chaque tabouret et chaque luminaire se glisse seul.</li>
          <li>Pour tourner la caméra, partez du plancher ou d&apos;un mur. Rien n&apos;est enregistré avant « Enregistrer ».</li>
          <li>Plafond de la pièce : {piPo(scene.plafond)}.</li>
        </ul>
      </details>
    </div>
  );
}
