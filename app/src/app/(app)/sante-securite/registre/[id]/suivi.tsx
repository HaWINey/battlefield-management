"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sstSuiviCocher } from "../../actions";

/** Liste de suivi CNESST d'une entrée : cases à cocher avec la date (textes modifiables dans les Réglages). */
export function SuiviCnesst({ id, points, suivi, aujourdhui }: { id: string; points: { cle: string; libelle: string }[]; suivi: Record<string, string>; aujourdhui: string }) {
  const router = useRouter();
  const [dates, setDates] = useState<Record<string, string>>(suivi);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function enregistrer(cle: string, date: string | null) {
    setErreur(null);
    demarrer(async () => {
      const r: { ok: boolean; error?: string } = await sstSuiviCocher(id, cle, date);
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      setDates((d) => {
        const n = { ...d };
        if (date) n[cle] = date;
        else delete n[cle];
        return n;
      });
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      {points.map((p) => {
        const date = dates[p.cle];
        return (
          <div key={p.cle} className="flex flex-wrap items-center gap-3 rounded-lg border p-2 text-sm">
            <input type="checkbox" className="h-5 w-5" disabled={enCours} checked={!!date} onChange={(e) => enregistrer(p.cle, e.target.checked ? aujourdhui : null)} aria-label={p.libelle} />
            <span className="flex-1">{p.libelle}</span>
            {date ? (
              <input type="date" className="h-9 rounded-md border bg-background px-2" value={date} disabled={enCours} onChange={(e) => e.target.value && enregistrer(p.cle, e.target.value)} />
            ) : null}
          </div>
        );
      })}
      {erreur ? <p role="alert" className="text-sm font-medium text-destructive">{erreur}</p> : null}
    </div>
  );
}
