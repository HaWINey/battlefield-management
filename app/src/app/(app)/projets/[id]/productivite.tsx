"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { terminerTacheProductivite } from "./productivite-actions";

export interface LigneProductivite {
  id: string; nom: string; unite: string; quantitePrevue: number | null; heuresPrevues: number | null; heuresPointees: number;
  quantiteRealisee: number | null; terminee: boolean; facteurs: string[];
}
const n2 = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

/** R34–R36 — Productivité des tâches issues de l'estimation : heures pointées vs prévues, quantité réalisée à la fin. */
export function ProductiviteTaches({ lignes, facteurs }: { lignes: LigneProductivite[]; facteurs: { code: string; nom: string; choix: string[] }[] }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        L&apos;équipe choisit la tâche en pointant. À la fin de chaque tâche, entrez la quantité réellement faite : le taux réel alimente la calibration
        des estimations (Estimations → Bibliothèque → Calibration).
      </p>
      <div className="divide-y rounded-md border">
        {lignes.map((l) => <Ligne key={l.id} l={l} facteurs={facteurs} />)}
      </div>
    </div>
  );
}

function Ligne({ l, facteurs }: { l: LigneProductivite; facteurs: { code: string; nom: string; choix: string[] }[] }) {
  const router = useRouter();
  const [quantite, setQuantite] = useState(String(l.quantiteRealisee ?? l.quantitePrevue ?? ""));
  const [choix, setChoix] = useState<Record<string, string>>(() => Object.fromEntries(l.facteurs.map((f) => f.split(":") as [string, string])));
  const [busy, start] = useTransition();
  const depasse = l.heuresPrevues ? l.heuresPointees > l.heuresPrevues * 1.1 : false;
  const taux = l.terminee && l.quantiteRealisee && l.heuresPointees > 0 ? l.quantiteRealisee / l.heuresPointees : null;
  return (
    <div className="space-y-2 p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-medium">{l.nom}</span>
        {l.terminee && <span className="rounded-full bg-success-doux px-2 text-xs text-success">terminée</span>}
        <span className="text-xs text-muted-foreground">
          prévu {l.quantitePrevue !== null ? `${n2(l.quantitePrevue)} ${l.unite}` : "—"} en {l.heuresPrevues !== null ? `${n2(l.heuresPrevues)} h` : "—"} ·{" "}
          <span className={cn(depasse && "font-semibold text-destructive")}>pointé {n2(l.heuresPointees)} h</span>
          {taux !== null ? ` · réel ${n2(taux)} ${l.unite}/h` : ""}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs text-muted-foreground">Quantité réalisée ({l.unite})
          <Input className="h-8 w-28" inputMode="decimal" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
        </label>
        {facteurs.map((f) => (
          <label key={f.code} className="flex flex-col text-xs text-muted-foreground">{f.nom}
            <select className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={choix[f.code] ?? ""} onChange={(e) => setChoix((c) => ({ ...c, [f.code]: e.target.value }))}>
              <option value="">normal</option>
              {f.choix.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        ))}
        <Button
          size="sm" disabled={busy}
          onClick={() => start(async () => {
            const q = Number(quantite.replace(",", ".").trim());
            if (!Number.isFinite(q) || q < 0) { toast.error("Quantité invalide"); return; }
            const r = await terminerTacheProductivite(l.id, { quantiteRealisee: q, facteurs: Object.entries(choix).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`) });
            if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
            if (r.error) toast.warning(r.error); else toast.success(r.tauxObserve ? `Enregistré : ${n2(r.tauxObserve)} ${l.unite}/h-personne` : "Enregistré");
            router.refresh();
          })}
        >{l.terminee ? "Mettre à jour" : "Terminer la tâche"}</Button>
      </div>
    </div>
  );
}
