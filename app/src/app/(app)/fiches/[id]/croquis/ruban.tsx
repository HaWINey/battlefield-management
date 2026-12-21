"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Keyboard, Radio, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TamponRuban, UNITES_NUES, type FrappeFinie, type SourceMesurePrise, type UniteNue } from "@/lib/fiches/ruban";
import { journaliserMesures, type MesureJournal } from "../../ruban-actions";
import type { DirectJournal } from "@/lib/reekon/journal-direct";

// ── Réglages gardés sur l'appareil ──────────────────────────────────────────────────────────────
const CLE_ACTIF = "croquis:ruban";
const CLE_UNITE_NUE = "ruban:uniteNue";
export function lireReglagesRuban(): { actif: boolean; uniteNue: UniteNue } {
  try {
    const u = window.localStorage.getItem(CLE_UNITE_NUE) as UniteNue | null;
    return { actif: window.localStorage.getItem(CLE_ACTIF) === "1", uniteNue: u && UNITES_NUES.some((x) => x.v === u) ? u : "po" };
  } catch { return { actif: false, uniteNue: "po" }; }
}
export function garderReglagesRuban(r: { actif?: boolean; uniteNue?: UniteNue }) {
  try {
    if (r.actif !== undefined) window.localStorage.setItem(CLE_ACTIF, r.actif ? "1" : "0");
    if (r.uniteNue) window.localStorage.setItem(CLE_UNITE_NUE, r.uniteNue);
  } catch { /* stockage refusé : réglage valable pour cette visite seulement */ }
}

// ── Écoute des touches du ruban ─────────────────────────────────────────────────────────────────
const SILENCE_MS = 450;

/**
 * Le ruban en mode clavier « tape » sans qu'aucun champ soit choisi : on écoute la page entière.
 * Rien n'est capté quand un champ de texte a le curseur (nom de la pièce, note), ni quand `actif` est faux.
 */
export function useEcouteRuban(actif: boolean, surFrappe: (f: FrappeFinie) => void, surEnCours?: (texte: string) => void) {
  const rappel = useRef(surFrappe); rappel.current = surFrappe;
  const enCours = useRef(surEnCours); enCours.current = surEnCours;
  useEffect(() => {
    if (!actif) return;
    const tampon = new TamponRuban();
    let silence: ReturnType<typeof setTimeout> | null = null;
    const finir = (f: FrappeFinie | null) => { enCours.current?.(""); if (f) rappel.current(f); };
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const c = e.target as HTMLElement | null;
      if (c && (c.tagName === "INPUT" || c.tagName === "TEXTAREA" || c.tagName === "SELECT" || c.isContentEditable)) return;
      const r = tampon.pousser(e.key, e.timeStamp);
      if (r === "ignore") return;
      e.preventDefault();
      e.stopPropagation();
      if (silence) clearTimeout(silence);
      if (r === "garde") {
        enCours.current?.(tampon.enCours);
        // Réglage de fin « aucune » : après un silence, une rafale d'appareil est une mesure complète.
        silence = setTimeout(() => { if (tampon.appareil) finir(tampon.vider()); }, SILENCE_MS);
      } else finir(r);
    };
    window.addEventListener("keydown", f, true);
    return () => { window.removeEventListener("keydown", f, true); if (silence) clearTimeout(silence); };
  }, [actif]);
}

// ── Retour sonore et tactile ────────────────────────────────────────────────────────────────────
let audio: AudioContext | null = null;
/** Bip court (aigu = reçu, grave = refusé) et vibration : on mesure sans regarder l'écran. `vibrer` faux = bip seulement (réglage de chantier). */
export function signalRuban(ok: boolean, vibrer = true) {
  if (vibrer) { try { navigator.vibrate?.(ok ? 60 : [80, 60, 80]); } catch { /* pas de vibreur */ } }
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 1175 : 196;
    g.gain.setValueAtTime(0.15, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + (ok ? 0.12 : 0.3));
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (ok ? 0.13 : 0.31));
  } catch { /* son refusé par le navigateur : la vibration et l'écran suffisent */ }
}

// ── Journal des prises : gardé sur l'appareil, envoyé quand le réseau le permet ─────────────────
type EnFile = MesureJournal & { ordreMur?: number };
const cleFile = (ficheId: string | null) => `ruban:journal:${ficheId ?? "essai"}`;
function lireFile(ficheId: string | null): EnFile[] {
  try { return JSON.parse(window.localStorage.getItem(cleFile(ficheId)) ?? "[]") as EnFile[]; } catch { return []; }
}
function ecrireFile(ficheId: string | null, file: EnFile[]) {
  try { window.localStorage.setItem(cleFile(ficheId), JSON.stringify(file.slice(-300))); } catch { /* plein : on garde ce qu'on peut */ }
}
function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

export function noterPrise(ficheId: string | null, p: { cible: string; ordreMur?: number; mm: number | null; texteBrut: string | null; source: SourceMesurePrise; suite: MesureJournal["suite"]; direct?: DirectJournal | null }) {
  ecrireFile(ficheId, [...lireFile(ficheId), { ...p, cle: uuid(), prisLe: new Date().toISOString(), appareil: navigator.userAgent.slice(0, 120) }]);
}

let envoiEnCours = false;
/**
 * Envoie le journal en attente. `refMur(ordre)` donne la référence ACTUELLE d'un mur : un mur neuf
 * change de référence à son premier enregistrement, la prise notée avant doit le suivre.
 */
export async function envoyerJournal(ficheId: string | null, refMur?: (ordre: number) => string | undefined): Promise<void> {
  if (envoiEnCours) return;
  const file = lireFile(ficheId);
  if (!file.length) return;
  envoiEnCours = true;
  try {
    const lot = file.slice(0, 50);
    const entrees: MesureJournal[] = lot.map(({ ordreMur, ...e }) => {
      const ref = ordreMur !== undefined ? refMur?.(ordreMur) : undefined;
      return ref ? { ...e, cible: `mur:${ref}` } : e;
    });
    const r = await journaliserMesures(ficheId, entrees);
    // Refus définitif (entrée invalide) : on ne bloque pas la file pour toujours.
    if (r.ok || !/Trop de mesures|introuvable/.test(r.error ?? "")) {
      const envoyees = new Set(lot.map((e) => e.cle));
      ecrireFile(ficheId, lireFile(ficheId).filter((e) => !envoyees.has(e.cle)));
    }
  } catch { /* hors ligne : au prochain essai */ } finally { envoiEnCours = false; }
}

// ── Panneau du relevé au ruban ──────────────────────────────────────────────────────────────────
export interface RecuRuban { texte: string; ok: boolean; detail: string }

export function PanneauRuban({ cible, valeurCible, fait, total, recu, enCours, uniteNue, annulable, indicateur, direct, voix, surVoisine, surAnnuler, surPave, surUniteNue, surArreter }: {
  /** Nom de la cible en cours (« Mur 3 »), ou null quand tout est mesuré. */
  cible: string | null;
  valeurCible: string | null;
  fait: number;
  total: number;
  recu: RecuRuban | null;
  enCours: string;
  uniteNue: UniteNue;
  annulable: boolean;
  indicateur: React.ReactNode;
  /** Bandeau du Bluetooth direct (lot J), en tête du panneau. */
  direct?: React.ReactNode;
  /** Bouton « Appuyer pour parler » (lot I), sous les boutons Annuler / Pavé / Arrêter. */
  voix?: React.ReactNode;
  surVoisine: (pas: 1 | -1) => void;
  surAnnuler: () => void;
  surPave: () => void;
  surUniteNue: (u: UniteNue) => void;
  surArreter: () => void;
}) {
  return (
    <div data-panneau-ruban className="sticky bottom-20 z-30 space-y-2 rounded-2xl border-2 border-primary bg-background p-3 shadow-2xl md:bottom-4 lg:col-start-2">
      {direct}
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" className="h-16 w-16 shrink-0" aria-label="Cible précédente" data-ruban-precedente onClick={() => surVoisine(-1)}><ChevronLeft className="h-8 w-8" /></Button>
        <div className="min-w-0 flex-1 text-center" aria-live="polite">
          <p className="flex items-center justify-center gap-1 text-xs font-semibold uppercase tracking-wide text-primary"><Radio className="h-3.5 w-3.5" /> Ruban · {fait}/{total} mesurés</p>
          <p data-ruban-cible className="truncate text-2xl font-bold leading-tight">{cible ?? "Tout est mesuré ✓"}</p>
          <p className={cn("text-base tabular-nums", valeurCible ? "text-muted-foreground" : "font-semibold text-warning")}>
            {cible ? (valeurCible ? `déjà ${valeurCible} — une nouvelle prise la vérifie` : "Appuyez sur le bouton du ruban") : "Flèches : reprendre une mesure"}
          </p>
        </div>
        <Button type="button" variant="outline" className="h-16 w-16 shrink-0" aria-label="Cible suivante" data-ruban-suivante onClick={() => surVoisine(1)}><ChevronRight className="h-8 w-8" /></Button>
      </div>

      <div data-ruban-recu={recu ? (recu.ok ? "ok" : "refus") : "rien"}
        className={cn("rounded-xl border px-3 py-2 text-center", !recu && !enCours && "bg-muted/40", recu?.ok && !enCours && "border-success-bord bg-success-doux", recu && !recu.ok && !enCours && "border-destructive-bord bg-destructive-doux")}>
        <p className={cn("min-h-12 text-5xl font-bold leading-none tabular-nums", recu && !recu.ok && !enCours && "text-destructive")}>{enCours || recu?.texte || "—"}</p>
        <p className="mt-1 text-sm text-muted-foreground">{enCours ? "réception…" : recu?.detail ?? "La dernière mesure reçue paraît ici."}</p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Button type="button" variant="outline" className="h-14 text-base" data-ruban-annuler disabled={!annulable} onClick={surAnnuler}><Undo2 className="h-5 w-5" /> Annuler</Button>
        <Button type="button" variant="outline" className="h-14 text-base" data-ruban-pave disabled={!cible} onClick={surPave}><Keyboard className="h-5 w-5" /> Pavé</Button>
        <Button type="button" variant="outline" className="h-14 text-base" data-ruban-arreter onClick={surArreter}><X className="h-5 w-5" /> Arrêter</Button>
      </div>
      {voix}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="flex items-center gap-2 text-muted-foreground">
          Nombre sans unité =
          <select data-ruban-unite-nue className="h-11 rounded-md border bg-background px-2 text-base font-medium text-foreground" value={uniteNue} onChange={(e) => surUniteNue(e.target.value as UniteNue)}>
            {UNITES_NUES.map((u) => <option key={u.v} value={u.v}>{u.libelle}</option>)}
          </select>
        </label>
        <Link href="/fiches/ruban" className="inline-flex h-11 items-center text-primary underline-offset-4 hover:underline">Brancher / essayer le ruban</Link>
      </div>
      {indicateur}
    </div>
  );
}
