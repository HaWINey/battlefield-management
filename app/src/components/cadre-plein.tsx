"use client";

import { useState } from "react";
import Link from "next/link";
import { BotMessageSquare, ChevronLeft, ExternalLink, Share2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AppIntegree {
  cle: string;
  titre: string;
  sousTitre: string;
  url: string;
  icone: "publier" | "chatbot";
}

const ICONES = { publier: Share2, chatbot: BotMessageSquare };

/**
 * Apps auto-hébergées (Postiz, ChatbotX) intégrées en onglets, en plein cadre :
 * hauteur exacte de la fenêtre (moins l'en-tête et la barre du bas au téléphone)
 * → un seul défilement, celui de l'app. Un onglet visité reste monté (caché) pour
 * ne pas perdre ce qu'on y faisait. « Ouvrir à part » sert à connecter un NOUVEAU
 * réseau : les fenêtres OAuth (Facebook/LinkedIn/TikTok) refusent l'iframe.
 */
export function CadrePlein({
  apps,
  initiale,
  retour,
}: {
  apps: AppIntegree[];
  initiale: string;
  retour?: { href: string; label: string } | null;
}) {
  const [active, setActive] = useState(apps.some((a) => a.cle === initiale) ? initiale : apps[0].cle);
  const [montees, setMontees] = useState<Set<string>>(() => new Set([active]));
  const [chargees, setChargees] = useState<Set<string>>(() => new Set());
  const courante = apps.find((a) => a.cle === active) ?? apps[0];

  const choisir = (cle: string) => {
    setActive(cle);
    setMontees((m) => new Set(m).add(cle));
    const u = new URL(window.location.href);
    u.searchParams.set("vue", cle);
    window.history.replaceState(null, "", u.toString());
  };

  return (
    <div className="flex h-[calc(100dvh-8.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full flex-col md:h-dvh" data-publier>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-card px-2 sm:px-3">
        {retour && (
          <Link
            href={retour.href}
            data-retour-section
            className="hidden items-center gap-0.5 whitespace-nowrap text-xs text-muted-foreground hover:text-foreground sm:inline-flex"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> {retour.label}
          </Link>
        )}
        <div className="flex gap-1 rounded-lg bg-muted p-0.5" role="tablist" data-onglets-apps>
          {apps.map((a) => {
            const Icone = ICONES[a.icone];
            return (
              <button
                key={a.cle}
                type="button"
                role="tab"
                aria-selected={a.cle === active}
                onClick={() => choisir(a.cle)}
                title={a.sousTitre}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium transition-colors",
                  a.cle === active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icone className="h-4 w-4" /> {a.titre}
              </button>
            );
          })}
        </div>
        <span className="hidden truncate text-xs text-muted-foreground lg:inline">{courante.sousTitre}</span>
        <a
          href={courante.url}
          target="_blank"
          rel="noopener"
          className="ml-auto inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground hover:text-foreground"
          title="Ouvrir dans un onglet (nécessaire pour connecter un nouveau réseau)"
        >
          <ExternalLink className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Ouvrir à part</span>
        </a>
      </div>

      <div className="relative flex-1">
        {apps.map((a) =>
          montees.has(a.cle) ? (
            <div key={a.cle} className={cn("absolute inset-0", a.cle !== active && "invisible")}>
              {!chargees.has(a.cle) && (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                  Chargement de {a.titre}…
                </div>
              )}
              <iframe
                src={a.url}
                title={a.titre}
                onLoad={() => setChargees((c) => new Set(c).add(a.cle))}
                className="relative block h-full w-full border-0"
                allow="clipboard-read; clipboard-write; fullscreen; microphone"
              />
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
