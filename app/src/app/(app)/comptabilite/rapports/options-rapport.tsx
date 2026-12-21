"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FileDown, Loader2, Printer, Sheet } from "lucide-react";
import { Button } from "@/components/ui/button";

const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm";

type Choix = { value: string; label: string }[];

/**
 * Barre d'options d'un rapport (lot 5) : période, comparaison, colonnes, % des produits, export Excel / PDF, impression.
 * Tout passe par l'adresse : la page serveur relit les options.
 */
export function OptionsRapport({
  nom,
  periodes,
  comparaisons,
  colonnes,
  valeurs,
  avec,
}: {
  nom: string;
  periodes: Choix;
  comparaisons: Choix;
  colonnes: Choix;
  valeurs: { periode: string; du: string; au: string; comparer: string; colonnes: string; pct: boolean };
  avec: { colonnes: boolean; comparer: boolean; pct: boolean };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [enCours, demarrer] = useTransition();
  const [du, setDu] = useState(valeurs.du);
  const [au, setAu] = useState(valeurs.au);

  function aller(changes: Record<string, string>) {
    const u = new URLSearchParams(sp.toString());
    u.delete("from");
    u.delete("to");
    for (const [k, v] of Object.entries(changes)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    if (u.get("periode") !== "perso") { u.delete("du"); u.delete("au"); }
    demarrer(() => router.replace(`${pathname}?${u.toString()}`, { scroll: false }));
  }

  const params = new URLSearchParams(sp.toString());
  const exporter = (format: string) => {
    const u = new URLSearchParams(params);
    u.set("format", format);
    return `/api/export/rapport/${nom}?${u.toString()}`;
  };

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-lg border bg-card p-3 print:hidden lg:flex-row lg:flex-wrap lg:items-end">
      <label className="space-y-1">
        <span className="block text-xs text-muted-foreground">Période</span>
        <select className={selectCls} value={valeurs.periode} onChange={(e) => aller(e.target.value === "perso" ? { periode: "perso", du: du || valeurs.du, au: au || valeurs.au } : { periode: e.target.value })}>
          {periodes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      {valeurs.periode === "perso" && (
        <div className="flex items-end gap-2">
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Du</span>
            <input type="date" value={du} onChange={(e) => setDu(e.target.value)} className={selectCls} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Au</span>
            <input type="date" value={au} onChange={(e) => setAu(e.target.value)} className={selectCls} />
          </label>
          <Button size="sm" variant="outline" onClick={() => aller({ periode: "perso", du, au })}>Appliquer</Button>
        </div>
      )}
      {avec.comparer && (
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">Comparer avec</span>
          <select className={selectCls} value={valeurs.comparer} onChange={(e) => aller({ comparer: e.target.value === "aucune" ? "" : e.target.value })}>
            {comparaisons.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
      )}
      {avec.colonnes && (
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">Colonnes</span>
          <select className={selectCls} value={valeurs.colonnes} onChange={(e) => aller({ colonnes: e.target.value })}>
            {colonnes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
      )}
      {avec.pct && (
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={valeurs.pct} onChange={(e) => aller({ pct: e.target.checked ? "1" : "" })} className="h-4 w-4 rounded border-input" />
          % des produits
        </label>
      )}
      {enCours && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" />}
      <div className="flex gap-2 lg:ml-auto">
        <Button asChild size="sm" variant="outline"><a href={exporter("xlsx")}><Sheet className="mr-1.5 h-4 w-4" />Excel</a></Button>
        <Button asChild size="sm" variant="outline"><a href={exporter("pdf")}><FileDown className="mr-1.5 h-4 w-4" />PDF</a></Button>
        <Button size="sm" variant="ghost" onClick={() => window.print()} title="Imprimer"><Printer className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}
