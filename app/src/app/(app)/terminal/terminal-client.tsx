"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { toast } from "sonner";
import { Copy, ClipboardList, Eraser, RefreshCw, Maximize2, Minimize2, Minus, Plus, SendHorizontal, ChevronsUp, ChevronsDown, ArrowUpToLine } from "lucide-react";

/** Uint8Array → base64 (UTF-8 sûr). */
function toB64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** base64 → Uint8Array. */
function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Lit tout le tampon (scrollback inclus) du terminal en texte brut. */
function lireBuffer(term: Terminal): string {
  const buf = term.buffer.active;
  const lignes: string[] = [];
  for (let i = 0; i < buf.length; i++) {
    const l = buf.getLine(i);
    lignes.push(l ? l.translateToString(true) : "");
  }
  return lignes.join("\n").replace(/\n+$/, "") + "\n";
}

type Etat = "connexion" | "connecté" | "déconnecté" | "erreur";

/** Collage « encadré » (bracketed paste) : un texte de plusieurs lignes arrive d'un bloc. */
const COLLAGE_DEBUT = "\x1b[200~";
const COLLAGE_FIN = "\x1b[201~";
/** Délai entre le texte et la touche Entrée (sinon l'Entrée peut être lue comme partie du texte). */
const DELAI_ENTREE_MS = 120;

const FONT_MIN = 10;
const FONT_MAX = 22;
const FONT_KEY = "crm-term-fontsize";

const TERM_THEME = {
  background: "#0b0b0e",
  foreground: "#e6e6e6",
  cursor: "#E85D75",
  cursorAccent: "#0b0b0e",
  selectionBackground: "rgba(232,93,117,0.35)",
  black: "#1b1b1f",
  red: "#ff6b81",
  green: "#4ade80",
  yellow: "#fbbf24",
  blue: "#60a5fa",
  magenta: "#e879c9",
  cyan: "#22d3ee",
  white: "#d4d4d4",
  brightBlack: "#6b7280",
  brightRed: "#ff8b9a",
  brightGreen: "#86efac",
  brightYellow: "#fde68a",
  brightBlue: "#93c5fd",
  brightMagenta: "#f0abfc",
  brightCyan: "#67e8f9",
  brightWhite: "#f5f5f5",
} as const;

/**
 * Terminal web attaché à la session tmux persistante de l'hôte (Claude Code y
 * tourne en continu — fermer cette page n'interrompt rien).
 */
export function TerminalClient() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const sessionRef = useRef<string | null>(null);
  const reconnectRef = useRef<() => void>(() => {});
  /** Envoie des octets à la session (même file que le clavier du terminal). */
  const envoyerRef = useRef<(d: string) => void>(() => {});
  const saisieRef = useRef<HTMLTextAreaElement>(null);
  const [saisie, setSaisie] = useState("");
  /** Lecture de l'historique (tmux, côté serveur) : null = on suit la sortie en direct. */
  const [defil, setDefil] = useState<{ position: number; historique: number } | null>(null);
  /** Lignes à défiler pas encore envoyées (molette, pavé tactile, doigt) — envoyées groupées. */
  const lignesEnAttenteRef = useRef(0);
  const minuterieDefilRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** lignes : molette / doigt ; page : Page↑ (1) ou Page↓ (-1) ; debut / fin : tout en haut / tout en bas. */
  const appelerDefiler = useCallback(async (corps: { lignes?: number; fin?: boolean; debut?: boolean; page?: 1 | -1 }) => {
    try {
      const r = await fetch("/api/terminal/defiler", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      if (!r.ok) return;
      const e = (await r.json()) as { enDefilement: boolean; position: number; historique: number };
      setDefil(e.enDefilement ? { position: e.position, historique: e.historique } : null);
    } catch { /* réseau : on réessaiera au prochain geste */ }
  }, []);

  /** n > 0 : remonter de n lignes ; n < 0 : redescendre. Regroupé ~15 fois/s au plus. */
  const defiler = useCallback((n: number) => {
    lignesEnAttenteRef.current += n;
    if (minuterieDefilRef.current) return;
    minuterieDefilRef.current = setTimeout(() => {
      minuterieDefilRef.current = null;
      const entier = Math.trunc(lignesEnAttenteRef.current);
      lignesEnAttenteRef.current -= entier;
      if (entier) void appelerDefiler({ lignes: entier });
    }, 70);
  }, [appelerDefiler]);
  const defilerRef = useRef(defiler);
  defilerRef.current = defiler;

  const [etat, setEtat] = useState<Etat>("connexion");
  const [plein, setPlein] = useState(false);
  const [fontSize, setFontSize] = useState<number>(() => {
    if (typeof window === "undefined") return 14;
    const v = Number(window.localStorage.getItem(FONT_KEY));
    return v >= FONT_MIN && v <= FONT_MAX ? v : 14;
  });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontWeight: 400,
      fontWeightBold: 600,
      lineHeight: 1.2,
      letterSpacing: 0,
      theme: TERM_THEME,
      scrollback: 10000,
      cursorStyle: "bar",
      macOptionIsMeta: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    fit.fit();

    // Défilement : la molette / le pavé tactile ne vont JAMAIS au programme (sinon, dans l'écran
    // secondaire de tmux, xterm.js les change en flèches ↑/↓ et Claude fait défiler ses anciennes
    // consignes). On les convertit en lignes et c'est le serveur qui fait défiler l'historique.
    const hauteurLigne = () => (term.options.fontSize ?? 14) * 1.2;
    term.attachCustomWheelEventHandler((e) => {
      const lignes = e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * term.rows : e.deltaY / hauteurLigne();
      defilerRef.current(-lignes);
      e.preventDefault();
      return false;
    });
    // Téléphone : glisser le doigt vers le bas = remonter dans l'historique.
    let yToucher: number | null = null;
    const toucherDebut = (e: TouchEvent) => { yToucher = e.touches.length === 1 ? e.touches[0].clientY : null; };
    const toucherBouge = (e: TouchEvent) => {
      if (yToucher === null || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      defilerRef.current((y - yToucher) / hauteurLigne());
      yToucher = y;
      e.preventDefault();
    };
    box.addEventListener("touchstart", toucherDebut, { passive: true });
    box.addEventListener("touchmove", toucherBouge, { passive: false });
    termRef.current = term;
    fitRef.current = fit;

    let es: EventSource | null = null;
    let fermé = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    // File d'entrée : évite les POST dans le désordre (une requête à la fois).
    let enVol = false;
    let tampon = "";
    async function flush() {
      if (enVol || !tampon || !sessionRef.current) return;
      const d = tampon;
      tampon = "";
      enVol = true;
      try {
        await fetch(`/api/terminal/input?id=${sessionRef.current}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ d: toB64(d) }),
        });
      } finally {
        enVol = false;
        if (tampon) void flush();
      }
    }

    function connect() {
      if (fermé) return;
      es?.close();
      setEtat("connexion");
      es = new EventSource(`/api/terminal/stream?cols=${term.cols}&rows=${term.rows}`);
      es.addEventListener("session", (e) => {
        sessionRef.current = (e as MessageEvent).data;
        setEtat("connecté");
        // On tape d'abord dans la zone de saisie locale (pas de latence) ; clic sur le terminal = saisie directe.
        saisieRef.current?.focus();
      });
      es.onmessage = (e) => term.write(fromB64(e.data));
      es.onerror = () => {
        es?.close();
        sessionRef.current = null;
        if (fermé) return;
        setEtat("déconnecté");
        // La session tmux persiste côté serveur : on retente sans rien perdre.
        retryTimer = setTimeout(connect, 2500);
      };
    }
    reconnectRef.current = () => {
      if (retryTimer) clearTimeout(retryTimer);
      connect();
    };
    connect();

    const offData = term.onData((d) => {
      tampon += d;
      void flush();
      setDefil(null); // taper fait revenir en bas (le serveur quitte le défilement)
    });
    envoyerRef.current = (d: string) => {
      tampon += d;
      void flush();
    };

    function onResize() {
      fit.fit();
      if (sessionRef.current) {
        void fetch(`/api/terminal/resize?id=${sessionRef.current}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cols: term.cols, rows: term.rows }),
        });
      }
    }
    window.addEventListener("resize", onResize);
    const ro = new ResizeObserver(onResize);
    ro.observe(box);

    return () => {
      fermé = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
      offData.dispose();
      window.removeEventListener("resize", onResize);
      box.removeEventListener("touchstart", toucherDebut);
      box.removeEventListener("touchmove", toucherBouge);
      ro.disconnect();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Applique la taille de police sans recréer le terminal.
  useEffect(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    term.options.fontSize = fontSize;
    fit.fit();
    if (typeof window !== "undefined") window.localStorage.setItem(FONT_KEY, String(fontSize));
    if (sessionRef.current) {
      void fetch(`/api/terminal/resize?id=${sessionRef.current}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cols: term.cols, rows: term.rows }),
      });
    }
  }, [fontSize]);

  // Suivi de l'état plein écran (touche Échap, etc.).
  useEffect(() => {
    const onFs = () => {
      setPlein(Boolean(document.fullscreenElement));
      // laisse le layout se stabiliser avant de recalculer la grille
      setTimeout(() => fitRef.current?.fit(), 60);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const copierSelection = useCallback(async () => {
    const sel = termRef.current?.getSelection();
    if (!sel) {
      toast.info("Aucune sélection — glisser pour sélectionner, ou « Copier tout ».");
      return;
    }
    try {
      await navigator.clipboard.writeText(sel);
      toast.success("Sélection copiée.");
    } catch {
      toast.error("Copie impossible (permissions du navigateur).");
    }
  }, []);

  const copierTout = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    try {
      await navigator.clipboard.writeText(lireBuffer(term));
      toast.success("Tout le texte du terminal a été copié.");
    } catch {
      toast.error("Copie impossible (permissions du navigateur).");
    }
  }, []);

  const effacer = useCallback(() => {
    termRef.current?.clear();
    termRef.current?.focus();
  }, []);

  /**
   * Zone de saisie locale : le texte est tapé dans le navigateur (aucune latence), puis envoyé
   * d'un coup. Une seule ligne : le texte tel quel ; plusieurs lignes : collage encadré, pour que
   * chaque retour à la ligne ne soit pas pris pour « Entrée ». Puis Entrée, après un court délai.
   */
  const envoyerSaisie = useCallback(() => {
    const texte = saisie.replace(/\r\n?/g, "\n");
    if (!texte.trim() || etat !== "connecté") return;
    envoyerRef.current(texte.includes("\n") ? `${COLLAGE_DEBUT}${texte}${COLLAGE_FIN}` : texte);
    setTimeout(() => envoyerRef.current("\r"), DELAI_ENTREE_MS);
    setSaisie("");
    setDefil(null); // le serveur quitte le défilement avant d'écrire
    saisieRef.current?.focus();
  }, [saisie, etat]);

  const pleinEcran = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrapRef.current?.requestFullscreen();
  }, []);

  const statutCls =
    etat === "connecté"
      ? "text-emerald-400"
      : etat === "connexion"
        ? "text-amber-400"
        : "text-rose-400";

  return (
    <div
      ref={wrapRef}
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0b0b0e] shadow-[0_0_50px_-20px_rgba(236,72,153,0.5)]"
    >
      {/* Barre de titre */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/10 bg-white/[0.03] px-3 py-2">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>
        <span className="hidden items-center gap-2 font-mono text-xs text-white/50 sm:flex">
          claude-crm · tmux
        </span>
        <span className={`ml-auto flex items-center gap-1.5 text-xs font-medium ${statutCls}`}>
          <span className="relative flex h-2 w-2">
            {etat === "connecté" && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            )}
            <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
          </span>
          {etat}
        </span>

        <div className="flex flex-wrap items-center gap-1 border-l border-white/10 pl-2">
          <TermBtn label="Réduire la police" onClick={() => setFontSize((f) => Math.max(FONT_MIN, f - 1))}>
            <Minus className="h-3.5 w-3.5" />
          </TermBtn>
          <span className="w-6 text-center font-mono text-2xs tabular-nums text-white/40">{fontSize}</span>
          <TermBtn label="Agrandir la police" onClick={() => setFontSize((f) => Math.min(FONT_MAX, f + 1))}>
            <Plus className="h-3.5 w-3.5" />
          </TermBtn>
          <span className="mx-1 h-4 w-px bg-white/10" />
          <TermBtn label="Début de la conversation" onClick={() => void appelerDefiler({ debut: true })}>
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </TermBtn>
          <TermBtn label="Remonter d'une page (Page↑)" onClick={() => void appelerDefiler({ page: 1 })}>
            <ChevronsUp className="h-3.5 w-3.5" />
          </TermBtn>
          <TermBtn label="Revenir en bas (sortie en direct)" onClick={() => void appelerDefiler({ fin: true })}>
            <ChevronsDown className="h-3.5 w-3.5" />
          </TermBtn>
          <span className="mx-1 h-4 w-px bg-white/10" />
          <TermBtn label="Copier la sélection (glisser pour sélectionner)" onClick={copierSelection}>
            <Copy className="h-3.5 w-3.5" />
          </TermBtn>
          <TermBtn label="Copier tout le texte du terminal" onClick={copierTout}>
            <ClipboardList className="h-3.5 w-3.5" />
          </TermBtn>
          <TermBtn label="Effacer l'affichage" onClick={effacer}>
            <Eraser className="h-3.5 w-3.5" />
          </TermBtn>
          <TermBtn label="Reconnecter" onClick={() => reconnectRef.current()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </TermBtn>
          <TermBtn label={plein ? "Quitter le plein écran" : "Plein écran"} onClick={pleinEcran}>
            {plein ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </TermBtn>
        </div>
      </div>

      {/* Zone terminal */}
      <div ref={boxRef} className="min-h-0 flex-1 overflow-hidden px-2 py-1.5" onClick={() => termRef.current?.focus()} />

      {/* Lecture de l'historique en cours */}
      {defil && (
        <div className="flex items-center justify-between gap-2 border-t border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs text-amber-200">
          <span>Lecture de l&apos;historique — {defil.position} ligne{defil.position > 1 ? "s" : ""} plus haut · taper revient en bas</span>
          <button type="button" onClick={() => void appelerDefiler({ fin: true })} className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium hover:bg-amber-400/20">
            <ChevronsDown className="h-3.5 w-3.5" /> Revenir en bas
          </button>
        </div>
      )}

      {/* Zone de saisie locale */}
      <form
        className="flex items-end gap-2 border-t border-white/10 bg-white/[0.03] px-2 py-2"
        onSubmit={(e) => { e.preventDefault(); envoyerSaisie(); }}
      >
        <textarea
          ref={saisieRef}
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              envoyerSaisie();
            } else if (e.key === "Escape" && !saisie) {
              // Zone vide : Échap part vers Claude (interrompre, fermer un menu).
              e.preventDefault();
              envoyerRef.current("\x1b");
            }
          }}
          rows={Math.min(6, Math.max(1, saisie.split("\n").length))}
          placeholder={etat === "connecté" ? "Écrire à Claude… (Entrée = envoyer)" : "En attente de connexion…"}
          aria-label="Saisie à envoyer au terminal"
          spellCheck
          className="min-h-[38px] flex-1 resize-none rounded-md border border-white/10 bg-black/40 px-3 py-2 font-mono text-sm text-white/90 placeholder:text-white/30 focus:border-primary/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!saisie.trim() || etat !== "connecté"}
          title="Envoyer (Entrée)"
          aria-label="Envoyer au terminal"
          className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-md bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-30"
        >
          <SendHorizontal className="h-4 w-4" />
        </button>
      </form>

      {/* Astuce sélection/copie */}
      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-white/[0.02] px-3 py-1 text-xs text-white/35">
        <span>Astuce : <strong className="font-medium text-white/50">Maj + Entrée</strong> nouvelle ligne · <strong className="font-medium text-white/50">Échap</strong> interrompre · <strong className="font-medium text-white/50">molette, pavé tactile ou doigt</strong> pour remonter · <strong className="font-medium text-white/50">glisser</strong> pour sélectionner · clic sur le terminal pour taper directement</span>
        <span className="hidden sm:inline">« Copier tout » copie toute la sortie</span>
      </div>
    </div>
  );
}

function TermBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="grid h-7 w-7 place-items-center rounded-md text-white/55 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      {children}
    </button>
  );
}
