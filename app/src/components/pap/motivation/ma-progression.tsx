"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.2) — <MaProgression> : objectifs du vendeur connecté (les siens et ceux de
 * l'équipe) avec barre de progression, et son rang du jour et de la semaine. Pour /terrain (chantier E l'affiche). Lit
 * GET /api/pap/motivation/ma-progression ; se rafraîchit toutes les `rafraichirS` secondes (défaut 120, 0 = jamais).
 */
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { BarreProgression } from "./barre-progression";

interface Vue {
  objectifs: { id: string; vendeurId: string | null; libelle: string; periode: "JOUR" | "SEMAINE" | "MOIS"; progression: { valeur: number; cible: number; pourcentage: number; atteint: boolean; reste: number } }[];
  rangs: { periode: "JOUR" | "SEMAINE" | "MOIS"; mesure: "PORTES" | "CONTACTS" | "RDV" | "VENTES"; rang: number | null; sur: number; valeur: number }[];
  aujourdhui: { portes: number; contacts: number; rdv: number; ventes: number };
}

export interface MaProgressionProps {
  className?: string;
  /** Rafraîchissement en secondes (défaut 120 ; 0 = au montage seulement). */
  rafraichirS?: number;
  /** Seulement les objectifs du jour (défaut : jour d'abord, puis semaine et mois). */
  jourSeulement?: boolean;
}

const PERIODE = { JOUR: "aujourd'hui", SEMAINE: "cette semaine", MOIS: "ce mois-ci" } as const;
const MESURE = { PORTES: "portes", CONTACTS: "contacts", RDV: "RDV", VENTES: "ventes" } as const;

export function MaProgression({ className, rafraichirS = 120, jourSeulement = false }: MaProgressionProps) {
  const [vue, setVue] = useState<Vue | null>(null);
  const [erreur, setErreur] = useState(false);

  const charger = useCallback(() => {
    fetch("/api/pap/motivation/ma-progression", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Vue) => {
        setVue(d);
        setErreur(false);
      })
      .catch(() => setErreur(true));
  }, []);

  useEffect(() => {
    charger();
    if (!rafraichirS) return;
    const t = setInterval(charger, rafraichirS * 1000);
    return () => clearInterval(t);
  }, [charger, rafraichirS]);

  if (!vue) {
    if (erreur) return <div className={cn("rounded-lg border p-4 text-sm text-muted-foreground", className)}>Progression indisponible (hors ligne ?).</div>;
    return <div className={cn("h-28 animate-pulse rounded-lg border bg-muted/40", className)} aria-busy="true" />;
  }
  const objectifs = jourSeulement ? vue.objectifs.filter((o) => o.periode === "JOUR") : vue.objectifs;

  return (
    <section className={cn("space-y-3 rounded-lg border bg-card p-4", className)} aria-label="Ma progression">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Ma progression</h2>
        <p className="text-xs text-muted-foreground tabular-nums">Aujourd&apos;hui : {vue.aujourdhui.portes} portes · {vue.aujourdhui.rdv} RDV</p>
      </div>
      {objectifs.length ? (
        <ul className="space-y-3">
          {objectifs.map((o) => (
            <li key={o.id}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                <span>{o.vendeurId ? "" : "Équipe : "}{o.libelle}</span>
                <span className="shrink-0 font-semibold tabular-nums">{o.progression.atteint ? "✅ " : ""}{o.progression.valeur} / {o.progression.cible}</span>
              </div>
              <BarreProgression pourcentage={o.progression.pourcentage} atteint={o.progression.atteint} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Aucun objectif pour l&apos;instant.</p>
      )}
      <div className="grid grid-cols-2 gap-2 text-center">
        {vue.rangs.filter((r) => r.periode !== "MOIS").map((r) => (
          <div key={`${r.periode}-${r.mesure}`} className="rounded-md bg-muted/50 p-2">
            <p className="text-xs text-muted-foreground">{MESURE[r.mesure]} {PERIODE[r.periode]}</p>
            <p className="text-lg font-semibold tabular-nums">{r.rang ? `${r.rang}${r.rang === 1 ? "er" : "e"}` : "—"}<span className="text-xs font-normal text-muted-foreground"> / {r.sur}</span></p>
          </div>
        ))}
      </div>
    </section>
  );
}
