"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { creerConfigurateurAction } from "./actions";

/** Nouveau configurateur : depuis une fiche de mesures (coquille) ou un gabarit. */
export function NouveauConfigurateur(p: { leadId?: string; clientId?: string; projectId?: string; fiches: { id: string; nom: string }[]; gabarits: { id: string; nom: string }[] }) {
  const [ouvert, setOuvert] = useState(false);
  const [source, setSource] = useState(p.fiches[0] ? `fiche:${p.fiches[0].id}` : p.gabarits[0] ? `gabarit:${p.gabarits[0].id}` : "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  if (!p.fiches.length && !p.gabarits.length) {
    return <span className="text-xs text-muted-foreground">Faire d&apos;abord une fiche de mesures</span>;
  }
  if (!ouvert) return <Button size="sm" variant="outline" onClick={() => setOuvert(true)}><Plus className="h-4 w-4" /> Nouveau</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="h-8 rounded-md border bg-background px-2 text-sm" value={source} onChange={(e) => setSource(e.target.value)}>
        {p.fiches.map((f) => <option key={f.id} value={`fiche:${f.id}`}>Fiche : {f.nom}</option>)}
        {p.gabarits.map((g) => <option key={g.id} value={`gabarit:${g.id}`}>Gabarit : {g.nom}</option>)}
      </select>
      <Button size="sm" disabled={enCours || !source} onClick={() => demarrer(async () => {
        const i = source.indexOf(":"), type = source.slice(0, i), id = source.slice(i + 1);
        const r = await creerConfigurateurAction({ ...(type === "fiche" ? { ficheId: id } : { gabaritId: id }), leadId: p.leadId ?? null, clientId: p.clientId ?? null, projectId: p.projectId ?? null });
        if (!r.ok) { setErreur(r.error ?? "Création impossible."); return; }
        router.push(`/configurateurs/${(r as { id?: string }).id}`);
      })}>{enCours ? "Création…" : "Créer"}</Button>
      <Button size="sm" variant="ghost" onClick={() => setOuvert(false)}>Annuler</Button>
      {erreur && <p className="w-full text-xs text-destructive">{erreur}</p>}
    </div>
  );
}
