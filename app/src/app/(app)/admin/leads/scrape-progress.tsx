"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { getScrapeProgress } from "./actions";
import type { ScrapeProgress } from "@/lib/scrapers/types";

interface RunInfo {
  statut: string;
  stats: ScrapeProgress | null;
  startedAt: string;
}

/** Estimation du nombre de rangées du registre RBQ (pour la barre pendant l'analyse). */
const EST_ROWS = 950_000;

const fmt = (n?: number) => (n ?? 0).toLocaleString("fr-CA");

export function ScrapeProgressBar({ initial }: { initial: RunInfo | null }) {
  const router = useRouter();
  const [run, setRun] = useState<RunInfo | null>(initial);
  const refreshedRef = useRef(false);

  const actif = run?.statut === "EN_COURS";

  // Quand le serveur fournit un autre run (nouveau scrape lancé, ou statut changé
  // après router.refresh()), on réaligne l'état local — sinon useState garde le
  // run initial figé et la barre n'apparaît jamais au démarrage.
  useEffect(() => {
    setRun(initial);
    refreshedRef.current = false;
  }, [initial?.startedAt, initial?.statut]);

  useEffect(() => {
    if (!actif) return;
    let alive = true;
    const tick = async () => {
      const r = await getScrapeProgress();
      if (!alive) return;
      setRun(r);
      if (r && r.statut !== "EN_COURS" && !refreshedRef.current) {
        refreshedRef.current = true;
        // Recharge la table + la carte « Dernier scrape » avec les résultats.
        router.refresh();
      }
    };
    const id = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [actif, router]);

  if (!actif) return null;

  const p = run?.stats ?? null;
  const phase = p?.phase ?? "telechargement";

  let pct = 4;
  let label = "Téléchargement du registre RBQ…";
  let indeterminate = true;

  if (phase === "analyse") {
    pct = Math.min(95, Math.round(((p?.visitees ?? 0) / EST_ROWS) * 100));
    label = `Analyse du registre — ${fmt(p?.visitees)} lignes lues · ${fmt(p?.trouves)} entreprise(s) retenue(s)`;
    indeterminate = false;
  } else if (phase === "import") {
    const done = p?.importes ?? 0;
    const tot = Math.max(1, p?.aImporter ?? 1);
    pct = Math.round((done / tot) * 100);
    label = `Import des leads — ${done}/${tot} · ${fmt(p?.crees)} créé(s), ${fmt(p?.fusionnes)} fusionné(s)`;
    indeterminate = false;
  }

  return (
    <Card className="mb-6 border-primary/40">
      <CardContent className="space-y-2 pt-6">
        <div className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2 font-medium">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Scraping en cours
          </span>
          {!indeterminate && <span className="tabular-nums text-muted-foreground">{pct}%</span>}
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          {indeterminate ? (
            <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/60" />
          ) : (
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500"
              style={{ width: `${pct}%` }}
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
