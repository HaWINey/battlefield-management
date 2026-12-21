"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §9 iPad, phase 3, chantier F) — onglets de la gestion du porte-à-porte
 * (/porte-a-porte/*). Défilent à l'horizontale sur iPad en portrait et en Split View ; cibles de 44 px.
 * Commissions, Classements et TV : pages du chantier G.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ONGLETS_PAP = [
  { href: "/porte-a-porte", libelle: "Carte", exact: true },
  { href: "/porte-a-porte/territoires", libelle: "Territoires" },
  { href: "/porte-a-porte/equipe", libelle: "Équipe" },
  { href: "/porte-a-porte/statistiques", libelle: "Statistiques" },
  { href: "/porte-a-porte/vendeurs", libelle: "Vendeurs" },
  { href: "/porte-a-porte/commissions", libelle: "Commissions" },
  { href: "/porte-a-porte/classements", libelle: "Classements" },
  { href: "/porte-a-porte/tv", libelle: "TV" },
];

export function OngletsPap() {
  const chemin = usePathname() ?? "";
  // Mode TV (plein écran par AirPlay) : pas d'onglets.
  if (chemin.startsWith("/porte-a-porte/tv")) return null;
  return (
    <nav aria-label="Porte-à-porte" className="-mx-1 mb-4 overflow-x-auto px-1 [scrollbar-width:none]">
      <ul className="flex min-w-max gap-1 rounded-xl border bg-card p-1">
        {ONGLETS_PAP.map((o) => {
          const actif = o.exact ? chemin === o.href : chemin === o.href || chemin.startsWith(`${o.href}/`);
          return (
            <li key={o.href}>
              <Link
                href={o.href}
                aria-current={actif ? "page" : undefined}
                className={cn(
                  "flex min-h-[44px] items-center rounded-lg px-3.5 text-sm font-medium transition-colors",
                  actif ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {o.libelle}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
