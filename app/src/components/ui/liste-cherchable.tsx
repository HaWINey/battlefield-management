"use client";

/**
 * Liste déroulante CHERCHABLE — remplace un long <select> natif (sous-traitants, fournisseurs, clients,
 * leads, comptes, projets…). On tape quelques lettres, la liste se réduit, on choisit.
 *
 *  - Recherche sans majuscules ni accents, dans n'importe quelle partie du texte, plusieurs mots
 *    (lib/recherche-texte.ts). Chaque option peut ajouter du texte de recherche invisible (`recherche` :
 *    contact, spécialité, ville…) et une ligne de détail visible (`detail`).
 *  - Clavier : ↑ ↓, Entrée, Échap, Tab ; tactile : un toucher ouvre, un toucher choisit.
 *  - Envoie EXACTEMENT la même valeur qu'un <select name=…> : un champ `name` porte l'identifiant choisi
 *    (FormData / formulaires GET). Utilisable contrôlé (`value` + `onChange`) ou non (`defaultValue`).
 *  - Tout se passe dans le navigateur, sur les données déjà envoyées par la page : aucune route nouvelle.
 *  - Rend au plus MAX_AFFICHES lignes à la fois (le DOM reste léger même avec 700 fiches).
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { filtrer } from "@/lib/recherche-texte";

export interface OptionCherchable {
  valeur: string;
  libelle: string;
  /** Ligne secondaire affichée sous le libellé (ex. « Jean Tremblay · Céramique »). */
  detail?: string;
  /** Texte de recherche supplémentaire, non affiché (ex. adresse, ville). */
  recherche?: string;
  desactivee?: boolean;
}

const MAX_AFFICHES = 60;

export function ListeCherchable({
  options,
  value,
  defaultValue,
  onChange,
  name,
  id,
  required,
  disabled,
  vide,
  placeholder = "— Choisir —",
  className,
  soumettreAuChoix,
  "aria-label": ariaLabel,
  ...donnees
}: {
  options: OptionCherchable[];
  value?: string;
  defaultValue?: string;
  onChange?: (valeur: string) => void;
  name?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  /** Libellé du choix « vide » (valeur ""), ex. « — Aucun projet — ». Absent = pas de choix vide. */
  vide?: string;
  placeholder?: string;
  className?: string;
  /** Soumet le formulaire englobant dès qu'un choix est fait (filtres GET). */
  soumettreAuChoix?: boolean;
  "aria-label"?: string;
  [donnee: `data-${string}`]: string | boolean | undefined;
}) {
  const controle = value !== undefined;
  const [interne, setInterne] = useState(defaultValue ?? "");
  const valeur = controle ? value : interne;
  const [ouvert, setOuvert] = useState(false);
  const [requete, setRequete] = useState("");
  const [actif, setActif] = useState(0);
  const racine = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const cache = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLUListElement>(null);
  const listeId = useId();

  const toutes = useMemo<OptionCherchable[]>(
    () => (vide !== undefined ? [{ valeur: "", libelle: vide }, ...options] : options),
    [options, vide],
  );
  const choisie = toutes.find((o) => o.valeur === valeur);
  const trouvees = useMemo(
    () => filtrer(toutes, requete, (o) => `${o.libelle} ${o.detail ?? ""} ${o.recherche ?? ""}`, (o) => o.libelle),
    [toutes, requete],
  );
  const affichees = trouvees.slice(0, MAX_AFFICHES);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (racine.current && !racine.current.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener("pointerdown", dehors);
    return () => document.removeEventListener("pointerdown", dehors);
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const i = Math.max(0, affichees.findIndex((o) => o.valeur === valeur));
    setActif(requete ? 0 : i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert, requete]);

  useEffect(() => {
    if (ouvert) liste.current?.querySelector<HTMLElement>(`[data-index="${actif}"]`)?.scrollIntoView({ block: "nearest" });
  }, [actif, ouvert]);

  const ouvrir = () => {
    if (disabled) return;
    setRequete("");
    setOuvert(true);
    requestAnimationFrame(() => champ.current?.focus());
  };
  const fermer = (rendreFocus = true) => {
    setOuvert(false);
    if (rendreFocus) bouton.current?.focus();
  };
  const choisir = (o: OptionCherchable | undefined) => {
    if (!o || o.desactivee) return;
    if (!controle) setInterne(o.valeur);
    onChange?.(o.valeur);
    fermer();
    if (soumettreAuChoix) {
      const f = cache.current?.form;
      if (f) {
        // La valeur du champ caché doit être à jour avant l'envoi.
        if (cache.current) cache.current.value = o.valeur;
        requestAnimationFrame(() => f.requestSubmit());
      }
    }
  };

  const clavier = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActif((a) => Math.min(a + 1, affichees.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Home") { e.preventDefault(); setActif(0); }
    else if (e.key === "End") { e.preventDefault(); setActif(affichees.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); choisir(affichees[actif]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fermer(); }
    else if (e.key === "Tab") fermer(false);
  };

  return (
    <div ref={racine} className={cn("relative", className)} data-liste-cherchable>
      <button
        ref={bouton}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        aria-label={ariaLabel}
        onClick={() => (ouvert ? fermer() : ouvrir())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); ouvrir(); }
          else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Taper directement sur le bouton ouvre la recherche avec cette lettre.
            e.preventDefault(); ouvrir(); setRequete(e.key);
          }
        }}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        {...donnees}
      >
        <span className={cn("min-w-0 truncate", (!choisie || choisie.valeur === "") && "text-muted-foreground")}>
          {choisie ? choisie.libelle : placeholder}
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {/* Porte la valeur dans les formulaires (même nom qu'avant) ; « required » validé par le navigateur. */}
      <input
        ref={cache}
        name={name}
        value={valeur}
        required={required}
        onChange={() => {}}
        tabIndex={-1}
        aria-hidden
        onFocus={() => bouton.current?.focus()}
        className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
      />
      {ouvert && (
        <div className="absolute left-0 z-50 mt-1 w-full min-w-[16rem] rounded-md border bg-popover text-popover-foreground shadow-lg" data-liste-panneau>
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="h-4 w-4 shrink-0 opacity-50" />
            <input
              ref={champ}
              value={requete}
              onChange={(e) => setRequete(e.target.value)}
              onKeyDown={clavier}
              placeholder="Rechercher…"
              role="combobox"
              aria-expanded
              aria-controls={listeId}
              aria-activedescendant={affichees[actif] ? `${listeId}-${actif}` : undefined}
              autoComplete="off"
              className="h-10 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
              data-liste-recherche
            />
          </div>
          <ul ref={liste} id={listeId} role="listbox" className="max-h-72 overflow-y-auto overscroll-contain p-1">
            {affichees.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground" data-aucun-resultat>Aucun résultat</li>}
            {affichees.map((o, i) => (
              <li
                key={o.valeur || "∅"}
                id={`${listeId}-${i}`}
                role="option"
                aria-selected={o.valeur === valeur}
                aria-disabled={o.desactivee || undefined}
                data-index={i}
                data-valeur={o.valeur}
                onPointerMove={() => setActif(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choisir(o)}
                className={cn(
                  "flex cursor-pointer select-none items-start gap-2 rounded-sm px-2 py-2 text-sm",
                  i === actif ? "bg-muted" : "hover:bg-muted/60",
                  o.desactivee && "cursor-not-allowed opacity-50",
                )}
              >
                <Check className={cn("mt-0.5 h-4 w-4 shrink-0", o.valeur === valeur ? "opacity-100" : "opacity-0")} />
                <span className="min-w-0">
                  <span className={cn("block truncate", o.valeur === "" && "text-muted-foreground")}>{o.libelle}</span>
                  {o.detail && <span className="block truncate text-xs text-muted-foreground">{o.detail}</span>}
                </span>
              </li>
            ))}
            {trouvees.length > MAX_AFFICHES && (
              <li className="px-3 py-2 text-center text-xs text-muted-foreground">
                {trouvees.length - MAX_AFFICHES} autre{trouvees.length - MAX_AFFICHES > 1 ? "s" : ""} : précisez la recherche
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
