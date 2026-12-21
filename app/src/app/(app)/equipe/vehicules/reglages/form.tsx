"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { enregistrerReglagesInspection } from "./actions";

type Point = { cle?: string; libelle: string; mensuel?: boolean };

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

export function FormReglagesInspection({ gabarit, rappel }: { gabarit: Point[]; rappel: { jour: number; heure: number } }) {
  const router = useRouter();
  const [points, setPoints] = useState<Point[]>(gabarit.map((p) => ({ ...p })));
  const [jour, setJour] = useState(rappel.jour);
  const [heure, setHeure] = useState(rappel.heure);
  const [enCours, setEnCours] = useState(false);

  const maj = (i: number, p: Partial<Point>) => setPoints((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const deplacer = (i: number, d: -1 | 1) =>
    setPoints((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const c = [...l];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });

  async function enregistrer() {
    setEnCours(true);
    try {
      const r = await enregistrerReglagesInspection({
        gabaritInspection: points.map((p) => ({ cle: p.cle ?? null, libelle: p.libelle, mensuel: !!p.mensuel })),
        rappelInspection: { jour, heure },
      });
      if (!r.ok) return void toast.error(r.error ?? "Réglages non enregistrés.");
      toast.success("Réglages enregistrés.");
      router.refresh();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Points à vérifier</CardTitle>
          <p className="text-sm text-muted-foreground">Un point « une fois par mois » n&apos;apparaît que la première semaine du mois (ex. pneu de secours).</p>
        </CardHeader>
        <CardContent className="space-y-2">
          <ul className="space-y-2">
            {points.map((p, i) => (
              <li key={p.cle ?? `nouveau-${i}`} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                <Input value={p.libelle} onChange={(e) => maj(i, { libelle: e.target.value })} aria-label={`Point ${i + 1}`} className="min-w-0 flex-1" />
                <label className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={!!p.mensuel} onChange={(e) => maj(i, { mensuel: e.target.checked })} /> une fois par mois
                </label>
                <Button type="button" size="icon" variant="ghost" aria-label="Monter" onClick={() => deplacer(i, -1)} disabled={i === 0}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" aria-label="Descendre" onClick={() => deplacer(i, 1)} disabled={i === points.length - 1}><ArrowDown className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" aria-label="Retirer" onClick={() => setPoints((l) => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" onClick={() => setPoints((l) => [...l, { libelle: "" }])}><Plus className="mr-1 h-4 w-4" /> Ajouter un point</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Rappel par texto</CardTitle>
          <p className="text-sm text-muted-foreground">
            Envoyé au conducteur habituel de chaque camion actif dont la vérification de la semaine n&apos;est pas faite. Un seul rappel par camion et par semaine, jamais la nuit ni après 20 h (heure de Québec).
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="block space-y-1 text-sm font-medium">
            Jour
            <select value={jour} onChange={(e) => setJour(Number(e.target.value))} className="h-10 w-full rounded-md border bg-background px-2">
              {JOURS.map((j, i) => <option key={j} value={i + 1}>{j}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm font-medium">
            Heure
            <select value={heure} onChange={(e) => setHeure(Number(e.target.value))} className="h-10 w-full rounded-md border bg-background px-2">
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h} h</option>)}
            </select>
          </label>
          <Button className="w-full" disabled={enCours} onClick={() => void enregistrer()}>Enregistrer les réglages</Button>
        </CardContent>
      </Card>
    </div>
  );
}
