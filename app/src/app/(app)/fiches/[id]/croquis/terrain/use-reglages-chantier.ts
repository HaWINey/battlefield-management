"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Confort de chantier (plan § 11), réglages GARDÉS SUR L'APPAREIL (localStorage « releve:chantier ») :
 * - écran qui reste allumé (Wake Lock ; le navigateur le relâche quand la page passe en arrière-plan : on le
 *   redemande au retour au premier plan) ;
 * - mode gants (zones tactiles agrandies) ;
 * - contraste « plein soleil » ;
 * - vibrations oui / non (`vibrer()` les respecte).
 */
export interface ReglagesChantier {
  ecranAllume: boolean;
  gants: boolean;
  pleinSoleil: boolean;
  vibrations: boolean;
}
export const REGLAGES_DEFAUT: ReglagesChantier = { ecranAllume: true, gants: false, pleinSoleil: false, vibrations: true };
const CLE = "releve:chantier";

export function lireReglagesChantier(): ReglagesChantier {
  try {
    const x = JSON.parse(window.localStorage.getItem(CLE) ?? "null") as Partial<ReglagesChantier> | null;
    if (!x || typeof x !== "object") return REGLAGES_DEFAUT;
    const b = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
    return { ecranAllume: b(x.ecranAllume, true), gants: b(x.gants, false), pleinSoleil: b(x.pleinSoleil, false), vibrations: b(x.vibrations, true) };
  } catch {
    return REGLAGES_DEFAUT;
  }
}

interface VerrouEcran { released: boolean; release(): Promise<void>; addEventListener(t: "release", f: () => void): void }
type NavigateurVerrou = Navigator & { wakeLock?: { request(type: "screen"): Promise<VerrouEcran> } };

export function useReglagesChantier() {
  const [reglages, setReglages] = useState<ReglagesChantier>(REGLAGES_DEFAUT);
  const [ecranTenu, setEcranTenu] = useState(false);
  const [ecranPossible, setEcranPossible] = useState(true);
  const verrou = useRef<VerrouEcran | null>(null);
  const voulu = useRef(reglages.ecranAllume); voulu.current = reglages.ecranAllume;
  const vibre = useRef(reglages.vibrations); vibre.current = reglages.vibrations;

  useEffect(() => {
    setReglages(lireReglagesChantier());
    setEcranPossible(!!(navigator as NavigateurVerrou).wakeLock);
  }, []);

  const changer = useCallback((p: Partial<ReglagesChantier>) => {
    setReglages((r) => {
      const n = { ...r, ...p };
      try { window.localStorage.setItem(CLE, JSON.stringify(n)); } catch { /* stockage refusé : valable pour cette visite */ }
      return n;
    });
  }, []);

  const demander = useCallback(async () => {
    const wl = (navigator as NavigateurVerrou).wakeLock;
    if (!wl || !voulu.current || document.visibilityState !== "visible") return;
    if (verrou.current && !verrou.current.released) return;
    try {
      const v = await wl.request("screen");
      verrou.current = v;
      setEcranTenu(true);
      v.addEventListener("release", () => { if (verrou.current === v) setEcranTenu(false); });
    } catch {
      setEcranTenu(false); // refusé (pile faible, réglage du système) : on réessaiera au prochain retour
    }
  }, []);

  const relacher = useCallback(async () => {
    const v = verrou.current;
    verrou.current = null;
    setEcranTenu(false);
    try { await v?.release(); } catch { /* déjà relâché */ }
  }, []);

  useEffect(() => {
    if (!reglages.ecranAllume) { void relacher(); return; }
    void demander();
    const visible = () => { if (document.visibilityState === "visible") void demander(); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
    };
  }, [reglages.ecranAllume, demander, relacher]);

  useEffect(() => () => { void relacher(); }, [relacher]);

  /** Vibration courte (ou motif) si l'appareil vibre et si le réglage le permet. */
  const vibrer = useCallback((motif: number | number[] = 50) => {
    if (!vibre.current) return;
    try { navigator.vibrate?.(motif); } catch { /* pas de vibreur */ }
  }, []);

  return { reglages, changer, ecranTenu, ecranPossible, vibrer };
}
