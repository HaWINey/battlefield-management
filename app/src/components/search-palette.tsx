"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ouvrirCreation } from "@/lib/commandes";
import { annonce, construireListe, deplacer, messageVide, MIN_CARACTERES, suiviRequetes, type Resultat as Result } from "./search-palette-logique";

const OPEN_EVENT = "bm-open-search";
const CLE_RECENTS = "bm-recherche-recents";
const MAX_RECENTS = 6;

function lireRecents(): Result[] {
  try {
    const l = JSON.parse(window.localStorage.getItem(CLE_RECENTS) ?? "[]") as unknown;
    return Array.isArray(l) ? l.filter((r): r is Result => !!r && typeof r.label === "string" && typeof r.href === "string" && typeof r.type === "string" && r.href.startsWith("/")).slice(0, MAX_RECENTS) : [];
  } catch {
    return [];
  }
}

/** Bouton qui ouvre la palette (montable plusieurs fois). */
export function SearchButton({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      aria-label="Rechercher"
      className={cn(
        "flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted",
        compact && "justify-center px-0",
        className,
      )}
    >
      <Search className="h-4 w-4 shrink-0" />
      {!compact && <span className="flex-1 text-left">Rechercher…</span>}
      {!compact && <kbd className="hidden rounded border bg-muted px-1.5 text-2xs sm:inline">⌘K</kbd>}
    </button>
  );
}

/**
 * Palette ⌘K : fiches trouvées par /api/search (leads, clients, soumissions, projets, factures… par nom, téléphone,
 * courriel, adresse ou numéro, sans accents) ET commandes (« Aller à » une page, « Créer » une soumission…), filtrées
 * par ce qui est tapé. Sans texte : les fiches ouvertes récemment (gardées dans ce navigateur) puis les commandes.
 * L3-05 : chaque frappe annule la recherche précédente (une réponse lente n'écrase jamais une plus récente), la
 * sélection au clavier reste visible (défilement), combobox / listbox pour le lecteur d'écran, fiches groupées par type.
 */
export function SearchPalette({ commandes = [] }: { commandes?: Result[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [recents, setRecents] = useState<Result[]>([]);
  const suivi = useRef(suiviRequetes());
  const idListe = useId();
  const idOption = (i: number) => `${idListe}-option-${i}`;
  const q = query.trim();
  /** Liste affichée, dans l'ordre du clavier (récents, commandes, fiches groupées par type). */
  const liste = useMemo(() => construireListe({ q, recents, commandes, fiches: results }), [q, recents, commandes, results]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      suivi.current.annuler();
      setQuery("");
      setResults([]);
      setLoading(false);
      setActive(0);
    } else setRecents(lireRecents());
  }, [open]);

  useEffect(() => {
    // Texte changé : ce qui est en vol ne sera jamais affiché (annulé + jeton périmé).
    suivi.current.annuler();
    const q = query.trim();
    if (q.length < MIN_CARACTERES) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(async () => {
      const { jeton, signal } = suivi.current.demarrer();
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal });
        const data = (await res.json()) as { results?: Result[] };
        if (!suivi.current.estCourante(jeton)) return;
        setResults(Array.isArray(data.results) ? data.results : []);
        setActive(0);
      } catch {
        if (suivi.current.estCourante(jeton)) setResults([]);
      } finally {
        if (suivi.current.estCourante(jeton)) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  // La sélection au clavier reste visible : la liste défile jusqu'à l'élément actif.
  useEffect(() => {
    if (!open) return;
    document.getElementById(`${idListe}-option-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, idListe, liste.length]);

  function go(r: Result) {
    // Une fiche ouverte (pas une commande) entre dans les récents de ce navigateur.
    if (r.type !== "Aller à" && r.type !== "Créer") {
      try {
        window.localStorage.setItem(CLE_RECENTS, JSON.stringify([r, ...lireRecents().filter((x) => x.href !== r.href)].slice(0, MAX_RECENTS)));
      } catch {
        // stockage indisponible (navigation privée) : pas de récents
      }
    }
    setOpen(false);
    // L3-07 : création en fenêtre (lead, client, RDV, tâche) ouverte sur la page courante par l'hôte des créations.
    // Au tour suivant : la palette a fini de se fermer avant que la fenêtre de création s'ouvre.
    if (r.fenetre) {
      const f = r.fenetre;
      setTimeout(() => ouvrirCreation(f), 0);
    }
    else router.push(r.href);
  }

  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => deplacer(a, 1, liste.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => deplacer(a, -1, liste.length));
    } else if (e.key === "Enter" && liste[active]) {
      e.preventDefault();
      go(liste[active]);
    }
  }

  const nbFiches = liste.filter((e) => e.groupe === "fiches").length;
  const actif = liste[active] ? idOption(active) : undefined;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="top-24 max-w-xl translate-y-0 gap-0 p-0">
        <DialogTitle className="sr-only">Recherche</DialogTitle>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            role="combobox"
            aria-label="Chercher une fiche, une page, ou créer"
            aria-autocomplete="list"
            aria-expanded={liste.length > 0}
            aria-controls={idListe}
            aria-activedescendant={actif}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={onInputKey}
            placeholder="Nom, téléphone, adresse, SOU-…, ou une page"
            className="h-12 flex-1 bg-transparent text-sm outline-none"
          />
          {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
        </div>
        <p className="sr-only" aria-live="polite">{annonce(q, loading, nbFiches)}</p>
        <div className="max-h-80 overflow-auto p-2">
          {liste.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{messageVide(q, loading)}</p>
          ) : (
            <ul id={idListe} role="listbox" aria-label="Résultats">
              {liste.map((r, i) => (
                <li key={`${r.groupe}:${r.type}:${r.href}:${i}`} role="presentation">
                  {r.entete && (
                    <p role="presentation" className={cn("px-3 pb-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground", i === 0 ? "pt-1" : "pt-2")}>
                      {r.entete}
                    </p>
                  )}
                  <div
                    id={idOption(i)}
                    role="option"
                    aria-selected={i === active}
                    onClick={() => go(r)}
                    onMouseMove={() => { if (i !== active) setActive(i); }}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm",
                      i === active ? "bg-muted" : "hover:bg-muted/60",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{r.label}</span>
                      {r.detail && <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>}
                    </span>
                    {r.groupe !== "fiches" && (
                      <Badge variant="outline" className="shrink-0">
                        {r.type}
                      </Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="hidden border-t px-3 py-2 text-2xs text-muted-foreground sm:block" aria-hidden="true">
          ↑↓ choisir · Entrée ouvrir · Échap fermer
        </p>
      </DialogContent>
    </Dialog>
  );
}
