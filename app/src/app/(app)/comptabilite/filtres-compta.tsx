"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm";

/**
 * Barre de filtres des listes comptables : recherche, statut, période (prédéfinie ou personnalisée), export Excel.
 * Tout passe par l'adresse (?q=&statut=&periode=&du=&au=) : la page serveur relit et pagine.
 */
export function FiltresCompta({
  recherche,
  statuts,
  periodes,
  avecPeriode,
  exportHref,
}: {
  recherche: string;
  statuts?: { value: string; label: string }[];
  periodes: { value: string; label: string }[];
  avecPeriode: boolean;
  exportHref: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [enCours, demarrer] = useTransition();
  const [q, setQ] = useState(sp.get("q") ?? "");

  function aller(changes: Record<string, string>) {
    const u = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    u.delete("page");
    const s = u.toString();
    demarrer(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  }

  // Recherche : appliquée 350 ms après la dernière frappe.
  useEffect(() => {
    if (q === (sp.get("q") ?? "")) return;
    const t = setTimeout(() => aller({ q: q.trim() }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const periode = sp.get("periode") ?? "tout";
  const filtre = Boolean(sp.get("q") || sp.get("statut") || (sp.get("periode") && sp.get("periode") !== "tout"));

  return (
    <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
      <div className="relative flex-1 lg:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={recherche} className="h-9 pl-9" aria-label="Rechercher" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {statuts && statuts.length > 0 && (
          <select className={selectCls} value={sp.get("statut") ?? ""} onChange={(e) => aller({ statut: e.target.value })} aria-label="Filtrer">
            <option value="">Tout afficher</option>
            {statuts.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        )}
        {avecPeriode && (
          <select className={selectCls} value={periode} onChange={(e) => aller({ periode: e.target.value === "tout" ? "" : e.target.value, ...(e.target.value === "perso" ? {} : { du: "", au: "" }) })} aria-label="Période">
            {periodes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        )}
        {avecPeriode && periode === "perso" && (
          <>
            <input type="date" className={selectCls} defaultValue={sp.get("du") ?? ""} onChange={(e) => aller({ du: e.target.value })} aria-label="Du" />
            <span className="text-xs text-muted-foreground">au</span>
            <input type="date" className={selectCls} defaultValue={sp.get("au") ?? ""} onChange={(e) => aller({ au: e.target.value })} aria-label="Au" />
          </>
        )}
        {filtre && (
          <Button variant="ghost" size="sm" className="gap-1" onClick={() => { setQ(""); demarrer(() => router.replace(pathname, { scroll: false })); }}>
            <X className="h-3.5 w-3.5" /> Effacer
          </Button>
        )}
        {enCours && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Chargement" />}
      </div>
      <Button asChild variant="outline" size="sm" className="gap-1.5 lg:ml-auto">
        <a href={exportHref}><Download className="h-4 w-4" /> Excel</a>
      </Button>
    </div>
  );
}
