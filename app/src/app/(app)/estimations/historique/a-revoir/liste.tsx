"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Check, Replace, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { accepterValeursAction, garderValeursAction, retirerValeursAction } from "../actions-estimateur";
import type { ValeurARevoirAffichee } from "./types";
import { confirmer } from "@/components/ui/confirmation";

/** Valeurs à revoir : garder (rien ne change), remplacer (accepter la nouvelle proposition), retirer du catalogue. */
export function ListeARevoir({ valeurs, propositionCouranteId, peutDecider }: { valeurs: ValeurARevoirAffichee[]; propositionCouranteId: string | null; peutDecider: boolean }) {
  const [choix, setChoix] = useState<Set<string>>(new Set());
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  const basculer = (id: string) => setChoix((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const executer = (f: () => Promise<{ ok: boolean; error?: string; n?: number }>, message: (n: number) => string) => demarrer(async () => {
    const r = await f();
    if (r.ok) { toast.success(message(r.n ?? 0)); setChoix(new Set()); router.refresh(); } else toast.error(r.error ?? "Erreur");
  });
  return (
    <div className="space-y-3">
      {peutDecider && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 text-sm shadow-sm" data-barre-revoir>
          <Button type="button" disabled={attente || choix.size === 0} data-garder
            onClick={() => executer(() => garderValeursAction([...choix]), (n) => `${n} valeur(s) gardée(s).`)}><Check className="mr-1 size-4" /> Garder ({choix.size})</Button>
          <Button type="button" variant="outline" className="text-destructive" disabled={attente || choix.size === 0} data-retirer onClick={async () => {
            if (!(await confirmer(`Retirer ${choix.size} valeur(s) de votre catalogue ? Ce qu'elles y ont écrit est retiré (un champ de politique reprend sa valeur d'avant, dans une nouvelle version datée d'aujourd'hui).`))) return;
            executer(() => retirerValeursAction([...choix]), (n) => `${n} valeur(s) retirée(s) du catalogue.`);
          }}><Trash2 className="mr-1 size-4" /> Retirer du catalogue</Button>
          <span className="text-xs text-muted-foreground">Rien ne change dans votre catalogue tant que vous ne décidez pas.</span>
        </div>
      )}
      <ul className="space-y-2">
        {valeurs.map((v) => (
          <li key={v.id} className="rounded-lg border bg-card p-3 text-sm" data-a-revoir={v.id}>
            <div className="flex flex-wrap items-start gap-2">
              {peutDecider && <input type="checkbox" className="mt-1 size-4" aria-label={`Choisir ${v.titre}`} checked={choix.has(v.id)} onChange={() => basculer(v.id)} />}
              <div className="min-w-0 flex-1">
                <p className="font-medium">{v.titre}</p>
                <p className="text-xs text-warning">À revoir : {v.raison}{v.depuis ? ` (depuis le ${v.depuis})` : ""}.</p>
                {v.sourceSupprimee && <p className="text-xs text-muted-foreground">Historique supprimé : les documents sources n&apos;existent plus.</p>}
              </div>
            </div>
            <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
              <div><dt className="text-muted-foreground">Dans votre catalogue</dt><dd className="font-medium">{v.valeur}</dd></div>
              <div><dt className="text-muted-foreground">Acceptée le</dt><dd>{v.accepteeLe ?? "—"}</dd></div>
              <div><dt className="text-muted-foreground">Nouvelle analyse</dt><dd>{v.remplacante ? v.remplacante.valeur : "aucune proposition"}</dd></div>
            </dl>
            {peutDecider && v.remplacante && propositionCouranteId && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={attente} data-remplacer={v.id}
                  onClick={() => executer(() => accepterValeursAction(propositionCouranteId, [v.remplacante!.id]), () => "Nouvelle valeur acceptée : l'ancienne est remplacée.")}>
                  <Replace className="mr-1 size-4" /> Remplacer par la nouvelle valeur
                </Button>
                <Link href="/estimations/historique/estimateur" className="text-xs underline">voir la proposition complète</Link>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
