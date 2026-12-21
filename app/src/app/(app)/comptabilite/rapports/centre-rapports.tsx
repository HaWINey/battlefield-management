"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Clock, Search, Star } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface RapportCatalogue { href: string; titre: string; desc: string; categorie: string; nouveau?: boolean }

const CLE_FAVORIS = "compta:rapports:favoris";
const CLE_RECENTS = "compta:rapports:recents";

function lire(cle: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(cle) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function ecrire(cle: string, v: string[]) {
  try { window.localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage indisponible : préférence non gardée */ }
}

/** Note la visite d'un rapport (liste « Récents » du centre, propre à ce navigateur). */
export function MarquerRecent({ href }: { href: string }) {
  useEffect(() => {
    ecrire(CLE_RECENTS, [href, ...lire(CLE_RECENTS).filter((h) => h !== href)].slice(0, 5));
  }, [href]);
  return null;
}

/** Centre de rapports façon QuickBooks : recherche, favoris (étoile), récents, catégories. */
export function CentreRapports({ rapports, categories }: { rapports: RapportCatalogue[]; categories: string[] }) {
  const [q, setQ] = useState("");
  const [favoris, setFavoris] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  useEffect(() => { setFavoris(lire(CLE_FAVORIS)); setRecents(lire(CLE_RECENTS)); }, []);

  const basculer = (href: string) => {
    const v = favoris.includes(href) ? favoris.filter((h) => h !== href) : [...favoris, href];
    setFavoris(v);
    ecrire(CLE_FAVORIS, v);
  };
  const filtres = useMemo(() => {
    const s = q.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
    if (!s) return rapports;
    return rapports.filter((r) => `${r.titre} ${r.desc} ${r.categorie}`.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").includes(s));
  }, [q, rapports]);
  const parHref = new Map(rapports.map((r) => [r.href, r]));
  const favs = favoris.map((h) => parHref.get(h)).filter((r): r is RapportCatalogue => Boolean(r));
  const recs = recents.map((h) => parHref.get(h.split("?")[0])).filter((r): r is RapportCatalogue => Boolean(r));

  const carte = (r: RapportCatalogue) => (
    <li key={r.href} className="group relative rounded-lg border bg-card transition-colors hover:bg-muted/50">
      <Link href={r.href} className="block p-4 pr-10">
        <p className="font-medium">
          {r.titre}
          {r.nouveau && <span className="ml-2 rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold uppercase text-primary">Nouveau</span>}
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">{r.desc}</p>
      </Link>
      <button
        type="button"
        onClick={() => basculer(r.href)}
        aria-label={favoris.includes(r.href) ? `Retirer ${r.titre} des favoris` : `Ajouter ${r.titre} aux favoris`}
        aria-pressed={favoris.includes(r.href)}
        className="absolute right-2 top-2 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Star className={cn("h-4 w-4", favoris.includes(r.href) && "fill-amber-400 text-warning")} />
      </button>
    </li>
  );

  return (
    <div className="space-y-6">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un rapport (ex. client, TPS, fournisseur)" className="pl-9" aria-label="Chercher un rapport" />
      </div>

      {!q && (favs.length > 0 || recs.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {favs.length > 0 && (
            <section>
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Star className="h-4 w-4 fill-amber-400 text-warning" /> Favoris</h2>
              <ul className="grid gap-2">{favs.map(carte)}</ul>
            </section>
          )}
          {recs.length > 0 && (
            <section>
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Clock className="h-4 w-4 text-muted-foreground" /> Récents</h2>
              <ul className="grid gap-2">{recs.slice(0, 4).map((r) => (
                <li key={r.href}><Link href={r.href} className="block rounded-lg border bg-card px-4 py-2.5 text-sm hover:bg-muted/50">{r.titre}</Link></li>
              ))}</ul>
            </section>
          )}
        </div>
      )}

      {categories.map((c) => {
        const liste = filtres.filter((r) => r.categorie === c);
        if (liste.length === 0) return null;
        return (
          <section key={c}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{c}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{liste.map(carte)}</ul>
          </section>
        );
      })}
      {filtres.length === 0 && <p className="text-sm text-muted-foreground">Aucun rapport ne correspond à « {q} ».</p>}
    </div>
  );
}
