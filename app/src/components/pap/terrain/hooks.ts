"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §9, T2.1, T2.8, T2.14) — crochets du navigateur pour l'appli vendeur :
 * position (watchPosition), écran gardé allumé (Wake Lock), réseau, appli installée (mode standalone), premier plan.
 */
import { useEffect, useRef, useState } from "react";

export interface Position { lat: number; lng: number; precisionM: number; direction: number | null; at: number }

/** Position du téléphone (GPS, haute précision) tant que `actif`. Erreur lisible si refusée. */
export function usePosition(actif: boolean): { position: Position | null; erreur: string | null } {
  const [position, setPosition] = useState<Position | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    if (!actif) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErreur("Ce téléphone ne donne pas sa position.");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setErreur(null);
        setPosition({ lat: p.coords.latitude, lng: p.coords.longitude, precisionM: p.coords.accuracy ?? 999, direction: Number.isFinite(p.coords.heading ?? NaN) && (p.coords.speed ?? 0) > 0.5 ? p.coords.heading : null, at: p.timestamp || Date.now() });
      },
      (e) => setErreur(e.code === 1 ? "Position refusée : Réglages → Confidentialité → Service de localisation → Safari (ou l'appli) → « Lorsque l'app est active »." : "Position introuvable pour l'instant."),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [actif]);
  return { position, erreur };
}

type Verrou = { release: () => Promise<void>; addEventListener?: (t: string, f: () => void) => void };

/** Garde l'écran allumé pendant le quart (Wake Lock ; repris au retour au premier plan). */
export function useEcranAllume(actif: boolean): boolean {
  const verrou = useRef<Verrou | null>(null);
  const [tenu, setTenu] = useState(false);
  useEffect(() => {
    const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<Verrou> } }).wakeLock;
    if (!actif || !wl) return;
    let fini = false;
    const prendre = async () => {
      if (fini || document.visibilityState !== "visible") return;
      try {
        verrou.current = await wl.request("screen");
        setTenu(true);
        verrou.current.addEventListener?.("release", () => setTenu(false));
      } catch {
        setTenu(false);
      }
    };
    void prendre();
    const vis = () => { if (document.visibilityState === "visible") void prendre(); };
    document.addEventListener("visibilitychange", vis);
    return () => {
      fini = true;
      document.removeEventListener("visibilitychange", vis);
      void verrou.current?.release().catch(() => undefined);
      verrou.current = null;
      setTenu(false);
    };
  }, [actif]);
  return tenu;
}

/** En ligne ? (navigator.onLine + événements online/offline) */
export function useEnLigne(): boolean {
  const [enLigne, setEnLigne] = useState(true);
  useEffect(() => {
    setEnLigne(navigator.onLine);
    const on = () => setEnLigne(true);
    const off = () => setEnLigne(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return enLigne;
}

/** L'appli est-elle ouverte depuis l'écran d'accueil ? (null = pas encore connu, au premier rendu) */
export function useInstallee(): { installee: boolean | null; ios: boolean } {
  const [etat, setEtat] = useState<{ installee: boolean | null; ios: boolean }>({ installee: null, ios: false });
  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installee = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    setEtat({ installee, ios });
  }, []);
  return etat;
}

/** Appelle `f` au retour au premier plan, au retour du réseau et à l'ouverture. */
export function useAuReveil(f: () => void) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    const appeler = () => ref.current();
    const vis = () => { if (document.visibilityState === "visible") appeler(); };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("online", appeler);
    window.addEventListener("pageshow", appeler);
    appeler();
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("online", appeler);
      window.removeEventListener("pageshow", appeler);
    };
  }, []);
}

/** Écran large (iPad) : mise en page à deux colonnes. */
export function useEcranLarge(): boolean {
  const [large, setLarge] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 768px)");
    const maj = () => setLarge(m.matches);
    maj();
    m.addEventListener?.("change", maj);
    return () => m.removeEventListener?.("change", maj);
  }, []);
  return large;
}
