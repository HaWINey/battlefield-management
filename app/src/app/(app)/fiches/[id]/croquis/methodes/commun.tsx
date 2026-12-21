"use client";

/**
 * Pièces communes des assistants de relevé avancés (lot E) : cadre plein écran, pavé numérique à gros
 * boutons, écoute du ruban, consommation d'une mesure venue d'ailleurs (Bluetooth direct, lot J).
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { afficherMesure, type UniteSaisie } from "@/lib/fiches/mesure-libre";
import { lireRuban, type SourceMesurePrise, type UniteNue } from "@/lib/fiches/ruban";
import { signalRuban, useEcouteRuban } from "../ruban";

/** Une mesure reçue par un assistant. Chaque `id` neuf est consommé UNE fois. */
export interface EntreeMesure {
  id: string;
  mm: number;
  source: SourceMesurePrise;
  texteBrut: string | null;
}

/** Une prise retenue par un assistant (pour le journal brut des mesures). */
export interface PriseMethode {
  mm: number;
  texteBrut: string | null;
  source: SourceMesurePrise;
  /** Ce qui a été mesuré, en clair (« Deux stations : A → coin 3 »). */
  quoi: string;
}

/** Props communes à tous les assistants. */
export interface PropsMethode<R> {
  /**
   * Ruban en mode clavier : tant que l'assistant est ouvert ET que `actif` est vrai, il écoute le ruban
   * lui-même (le tableau blanc doit alors couper sa propre écoute : voir integration/E.md).
   */
  ruban?: { actif: boolean; uniteNue: UniteNue };
  /** Mesure venue d'ailleurs (ex. Bluetooth direct) : chaque nouvel `id` est appliqué une fois à la cible en cours. */
  entree?: EntreeMesure | null;
  /** Unité d'affichage (défaut pieds-pouces). */
  unite?: UniteSaisie;
  /** Chaque prise retenue, pour le journal brut (journaliser(...) du tableau blanc). */
  surPrise?: (p: PriseMethode) => void;
  /** Résultat final : l'écran appelant le convertit en modification de la fiche. */
  surTermine: (r: R) => void;
  surFermer: () => void;
}

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40;
  o[8] = (o[8] & 0x3f) | 0x80;
  const h = Array.from(o, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export const nouvelId = uuid;

/**
 * Écoute le ruban (mode clavier) tant que `actif` ; rend la dernière mesure lue (nouvel `id` à chaque
 * prise), le texte en cours de réception et le dernier refus (illisible).
 */
export function useMesuresRuban(actif: boolean, uniteNue: UniteNue): { derniere: EntreeMesure | null; enCours: string; refus: string | null } {
  const [derniere, setDerniere] = useState<EntreeMesure | null>(null);
  const [enCours, setEnCours] = useState("");
  const [refus, setRefus] = useState<string | null>(null);
  useEcouteRuban(actif, (f) => {
    const l = lireRuban(f.brut, uniteNue);
    if (!l) { signalRuban(false); setRefus(f.brut.slice(0, 14)); return; }
    setRefus(null);
    setDerniere({ id: uuid(), mm: l.mm, source: f.appareil ? "RUBAN" : "DOIGT", texteBrut: f.brut });
  }, setEnCours);
  return { derniere, enCours, refus };
}

/** Appelle `f` une fois par nouvelle mesure (ruban ou entrée externe). */
export function useConsommer(entrees: (EntreeMesure | null | undefined)[], f: (e: EntreeMesure) => void) {
  const vus = useRef(new Set<string>());
  const rappel = useRef(f); rappel.current = f;
  const cle = entrees.map((e) => e?.id ?? "").join("|");
  useEffect(() => {
    for (const e of entrees) {
      if (!e || vus.current.has(e.id)) continue;
      vus.current.add(e.id);
      rappel.current(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle]);
}

/** Cadre plein écran (portail dans <body>) avec un titre et un gros bouton Fermer. */
export function CadreMethode({ titre, sousTitre, surFermer, children, pied }: { titre: string; sousTitre?: string; surFermer: () => void; children: React.ReactNode; pied?: React.ReactNode }) {
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  if (!monte) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-label={titre} data-methode-cadre>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{titre}</p>
          {sousTitre && <p className="truncate text-sm text-muted-foreground">{sousTitre}</p>}
        </div>
        <Button type="button" variant="outline" className="h-14 w-14 shrink-0" aria-label="Fermer" data-methode-fermer onClick={surFermer}><X className="h-6 w-6" /></Button>
      </div>
      <div className="mx-auto w-full max-w-2xl flex-1 space-y-3 overflow-y-auto p-3">{children}</div>
      {pied && <div className="mx-auto w-full max-w-2xl border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{pied}</div>}
    </div>,
    document.body,
  );
}

/** Grande valeur affichée (dernière mesure, cible en cours). */
export function GrosChiffre({ etiquette, valeur, ton = "neutre", detail }: { etiquette: string; valeur: string; ton?: "neutre" | "ok" | "attente" | "danger"; detail?: string }) {
  return (
    <div data-gros-chiffre={ton} className={cn("rounded-xl border px-3 py-2 text-center",
      ton === "ok" && "border-success-bord bg-success-doux", ton === "attente" && "border-warning-bord bg-warning-doux", ton === "danger" && "border-destructive-bord bg-destructive-doux")}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{etiquette}</p>
      <p className={cn("min-h-12 text-4xl font-bold leading-tight tabular-nums", ton === "danger" && "text-destructive")}>{valeur}</p>
      {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
    </div>
  );
}

const TOUCHES: { t: string; ajout?: string }[] = [
  { t: "7" }, { t: "8" }, { t: "9" }, { t: "⌫" },
  { t: "4" }, { t: "5" }, { t: "6" }, { t: "pi", ajout: "'" },
  { t: "1" }, { t: "2" }, { t: "3" }, { t: "po", ajout: '"' },
  { t: "espace", ajout: " " }, { t: "0" }, { t: ",", ajout: "," }, { t: "/", ajout: "/" },
  { t: "cm", ajout: " cm" }, { t: "m", ajout: " m" },
];

/**
 * Pavé numérique à gros boutons (même lecture que le ruban : pieds-pouces, pouces, métrique). `zeroPermis`
 * pour un décalage nul ; `signe` pour un décalage qui peut être de l'autre côté.
 */
export function PaveMethode({ titre, initialeMm, unite = "pi-po", zeroPermis = false, surValider, surFermer }: {
  titre: string;
  initialeMm?: number | null;
  unite?: UniteSaisie;
  zeroPermis?: boolean;
  surValider: (mm: number, source: SourceMesurePrise, texte: string) => void;
  surFermer: () => void;
}) {
  const [texte, setTexte] = useState(initialeMm != null && initialeMm > 0 ? afficherMesure(initialeMm, unite) : "");
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  const zero = zeroPermis && /^\s*0+([.,]0*)?\s*(cm|m|mm|'|"|po|pi)?\s*$/i.test(texte);
  const lue = zero ? { mm: 0 } : lireRuban(texte, "po");
  const valider = () => { if (lue) surValider(lue.mm, "DOIGT", texte); };
  const rValider = useRef(valider); rValider.current = valider;
  const rFermer = useRef(surFermer); rFermer.current = surFermer;
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === "Enter") { e.preventDefault(); rValider.current(); }
      else if (e.key === "Escape") rFermer.current();
      else if (e.key === "Backspace") { e.preventDefault(); setTexte((x) => x.slice(0, -1)); }
      else if (e.key.length === 1 && /[0-9 ,./'"cmpio]/i.test(e.key)) { e.preventDefault(); setTexte((x) => (x + e.key).slice(0, 24)); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);
  if (!monte) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40" onClick={surFermer} role="dialog" aria-label={titre}>
      <div className="w-full max-w-xl space-y-3 rounded-t-2xl border bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl" onClick={(e) => e.stopPropagation()} data-methode-pave>
        <div className="flex items-center justify-between">
          <p className="font-semibold">{titre}</p>
          <Button type="button" variant="ghost" className="h-14 w-14" aria-label="Fermer" onClick={surFermer}><X className="h-5 w-5" /></Button>
        </div>
        <div className="rounded-lg border bg-muted/40 px-3 py-2">
          <p className="min-h-9 text-3xl font-semibold tabular-nums">{texte || <span className="text-muted-foreground">12&apos; 7 1/2&quot;</span>}</p>
          <p className={cn("text-sm", texte && !lue ? "text-destructive" : "text-muted-foreground")}>
            {!texte ? "Pieds-pouces (12' 7 1/2\"), pouces (151 1/2) ou métrique (383 cm, 3,83 m)" : lue ? `= ${afficherMesure(lue.mm, "cm")} · ${afficherMesure(lue.mm, "pi-po")}` : "Mesure illisible"}
          </p>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {TOUCHES.map((k) => (
            <button key={k.t} type="button" data-touche={k.t}
              onClick={() => (k.t === "⌫" ? setTexte((x) => x.slice(0, -1)) : setTexte((x) => (x + (k.ajout ?? k.t)).replace(/\s{2,}/g, " ").slice(0, 24)))}
              className={cn("h-14 rounded-lg border bg-card text-xl font-semibold active:bg-muted", ["pi", "po", "cm", "m", "espace", "⌫"].includes(k.t) && "text-base", k.t === "⌫" && "bg-muted")}>
              {k.t === "pi" ? "pi '" : k.t === "po" ? 'po "' : k.t === "espace" ? "␣" : k.t}
            </button>
          ))}
          <Button type="button" className="col-span-2 h-14 text-lg" disabled={!lue} data-methode-valider onClick={valider}><Check className="h-5 w-5" /> Enregistrer</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Mesure (mm) en clair dans l'unité choisie ; « — » si absente. */
export const texteMm = (mm: number | null | undefined, unite: UniteSaisie): string => (mm == null ? "—" : mm === 0 ? "0" : afficherMesure(Math.abs(mm), unite));

/** Pieds carrés lisibles (« 123,4 pi² »). */
export const texteAire = (mm2: number): string => `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(mm2 / 304.8 ** 2)} pi²`;
