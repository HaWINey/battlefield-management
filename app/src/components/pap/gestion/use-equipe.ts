"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.4, chantier F) — équipe en direct : GET /api/pap/equipe toutes les 15 s
 * (pause quand l'onglet est caché, reprise immédiate au retour).
 */
import { useEffect, useState } from "react";
import type { Activite, MembreEquipe } from "@/lib/pap/equipe";

const INTERVALLE_EQUIPE_MS = 15_000;

export interface DonneesEquipe {
  membres: MembreEquipe[];
  activite: Activite[];
}

export function useEquipe(actif: boolean = true): { donnees: DonneesEquipe | null; erreur: string | null; misAJour: Date | null } {
  const [donnees, setDonnees] = useState<DonneesEquipe | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [misAJour, setMisAJour] = useState<Date | null>(null);

  useEffect(() => {
    if (!actif) return;
    let arret = false;
    let minuterie: ReturnType<typeof setTimeout> | null = null;
    let ctl: AbortController | null = null;
    async function charger() {
      if (minuterie) clearTimeout(minuterie);
      if (document.visibilityState === "hidden") return;
      ctl?.abort();
      ctl = new AbortController();
      try {
        const r = await fetch("/api/pap/equipe", { signal: ctl.signal, cache: "no-store" });
        if (!r.ok) throw new Error(`Équipe : HTTP ${r.status}`);
        const j = (await r.json()) as DonneesEquipe;
        if (arret) return;
        setDonnees(j);
        setErreur(null);
        setMisAJour(new Date());
      } catch (e) {
        if (!arret && !(e instanceof DOMException && e.name === "AbortError")) setErreur(e instanceof Error ? e.message : "Erreur");
      }
      if (!arret) minuterie = setTimeout(charger, INTERVALLE_EQUIPE_MS);
    }
    const visible = () => {
      if (document.visibilityState === "visible") void charger();
    };
    void charger();
    document.addEventListener("visibilitychange", visible);
    return () => {
      arret = true;
      if (minuterie) clearTimeout(minuterie);
      ctl?.abort();
      document.removeEventListener("visibilitychange", visible);
    };
  }, [actif]);

  return { donnees, erreur, misAJour };
}
