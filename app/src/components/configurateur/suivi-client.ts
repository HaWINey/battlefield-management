"use client";

/**
 * Suivi anonyme de la page client : compte localement ce qui est essayé (clés « zone:<id>:<variante> »,
 * « fini:<role>:<cle> », « vue:<id> », « plan »…) et le temps passé page visible ; envoie les incréments toutes les
 * 30 s et quand la page passe en arrière-plan (sendBeacon). Aucune donnée personnelle.
 */

import { useCallback, useEffect, useRef } from "react";
import type { Choix } from "@/lib/configurateur-3d/scene/schema";

export function useSuivi(token: string): { noter: (cle: string) => void; noterChoix: (p: Partial<Choix>) => void } {
  const essais = useRef<Record<string, number>>({});
  const secondes = useRef(0);
  const nouvelleSession = useRef(true);
  const url = `/api/public/configurateur/${encodeURIComponent(token)}/suivi`;

  const envoyer = useCallback((fin: boolean) => {
    const e = essais.current, s = Math.round(secondes.current);
    if (!Object.keys(e).length && s < 1 && !nouvelleSession.current) return;
    const corps = JSON.stringify({ essais: e, secondes: s, nouvelleSession: nouvelleSession.current });
    essais.current = {}; secondes.current = 0; nouvelleSession.current = false;
    try {
      if (fin && navigator.sendBeacon) navigator.sendBeacon(url, new Blob([corps], { type: "application/json" }));
      else fetch(url, { method: "POST", body: corps, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => undefined);
    } catch { /* suivi au mieux */ }
  }, [url]);

  useEffect(() => {
    let dernier = performance.now();
    const tic = setInterval(() => {
      const t = performance.now();
      if (document.visibilityState === "visible") secondes.current += Math.min(5, (t - dernier) / 1000);
      dernier = t;
    }, 1000);
    const envoi = setInterval(() => envoyer(false), 30_000);
    const cache = () => { if (document.visibilityState === "hidden") envoyer(true); };
    document.addEventListener("visibilitychange", cache);
    window.addEventListener("pagehide", cache);
    return () => { clearInterval(tic); clearInterval(envoi); document.removeEventListener("visibilitychange", cache); window.removeEventListener("pagehide", cache); envoyer(true); };
  }, [envoyer]);

  const noter = useCallback((cle: string) => { essais.current[cle] = (essais.current[cle] ?? 0) + 1; }, []);
  const noterChoix = useCallback((p: Partial<Choix>) => {
    for (const [z, v] of Object.entries(p.variantes ?? {})) noter(`zone:${z}:${v}`);
    for (const [r, c] of Object.entries(p.finis ?? {})) if (c) noter(`fini:${r}:${c}`);
    for (const [m, c] of Object.entries(p.murs ?? {})) noter(`mur:${m}:${c}`);
    for (const [k, v] of Object.entries(p.styles ?? {})) if (v) noter(`style:${k}:${v}`);
  }, [noter]);
  return { noter, noterChoix };
}
