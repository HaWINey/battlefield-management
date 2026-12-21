"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useBanqueVisible } from "./banque-visible";
import { CENTRES, MENU_NOUVEAU, centreActif, sousActif } from "./centres";

/**
 * Navigation du module : 6 centres (première rangée), sous-onglets du centre actif (deuxième rangée)
 * et bouton « + Nouveau ». La banque reste cachée hors du responsable (plan 20).
 */
export function ComptabiliteNav() {
  const pathname = usePathname();
  const banque = useBanqueVisible();
  const centres = CENTRES.filter((c) => banque || c.cle !== "banque");
  const actif = centreActif(pathname, centres);
  const sous = actif ? sousActif(pathname, actif) : null;

  return (
    <div className="mb-6">
      <div className="flex items-end gap-2 border-b">
        <nav className="-mb-px flex flex-1 gap-1 overflow-x-auto" aria-label="Centres de la comptabilité">
          {centres.map((c) => (
            <Link
              key={c.cle}
              href={c.href}
              className={cn(
                "whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                actif?.cle === c.cle
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:border-primary/30 hover:text-foreground",
              )}
            >
              {c.label}
            </Link>
          ))}
        </nav>
        <MenuNouveau banque={banque} />
      </div>
      {actif && actif.sous.length > 0 && (
        <nav className="mt-2 flex gap-1 overflow-x-auto" aria-label={`Sections : ${actif.label}`}>
          {actif.sous
            .filter((s) => banque || !s.href.startsWith("/comptabilite/connexions"))
            .map((s) => (
              <Link
                key={s.href}
                href={s.href}
                className={cn(
                  "whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  sous?.href === s.href ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {s.label}
              </Link>
            ))}
        </nav>
      )}
    </div>
  );
}

function MenuNouveau({ banque }: { banque: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOuvert(false), [pathname]);
  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === "Escape") setOuvert(false); };
    document.addEventListener("mousedown", fermer);
    document.addEventListener("keydown", echap);
    return () => { document.removeEventListener("mousedown", fermer); document.removeEventListener("keydown", echap); };
  }, [ouvert]);

  return (
    <div ref={ref} className="relative mb-1.5 shrink-0">
      <Button size="sm" className="gap-1" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} aria-haspopup="menu">
        <Plus className="h-4 w-4" /> Nouveau <ChevronDown className="h-3 w-3 opacity-70" />
      </Button>
      {ouvert && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 grid w-[min(92vw,36rem)] grid-cols-1 gap-4 rounded-xl border bg-popover p-4 text-popover-foreground shadow-xl sm:grid-cols-3"
        >
          {MENU_NOUVEAU.map((col) => (
            <div key={col.titre}>
              <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{col.titre}</p>
              <ul className="space-y-0.5">
                {col.entrees
                  .filter((e) => banque || !e.banque)
                  .map((e) => (
                    <li key={e.href}>
                      <Link role="menuitem" href={e.href} className="block rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                        {e.label}
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
