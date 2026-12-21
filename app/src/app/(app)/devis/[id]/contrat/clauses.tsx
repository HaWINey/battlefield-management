"use client";
/**
 * Plan 22 — clauses du contrat groupées par section (onglet Contrat) : interrupteur par clause facultative, retour à
 * la règle, raison de chaque proposition (au survol ET en petit texte : le survol n'existe pas au téléphone).
 */
import { RotateCcw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { contratChoisirClause } from "../../contrat-actions";
import type { ClauseVue } from "./types";
import { useActionContrat } from "./utiliser-action";

/** Badges d'une clause : d'où vient son état. */
function Badges({ c }: { c: ClauseVue }) {
  return (
    <span className="flex flex-wrap gap-1">
      {c.obligatoire ? (
        <Badge variant="secondary">Obligatoire</Badge>
      ) : c.source === "manuel" ? (
        <Badge variant="outline">{c.inclure ? "Ajoutée à la main" : "Retirée à la main"}</Badge>
      ) : c.inclure ? (
        <Badge variant="outline">Proposée (règle)</Badge>
      ) : (
        <Badge variant="muted">Retirée</Badge>
      )}
      {c.suggestion && (
        <Badge variant="outline" className="gap-1">
          <Sparkles className="h-3 w-3" /> Suggestion IA
        </Badge>
      )}
    </span>
  );
}

/** Interrupteur accessible (role="switch"), couleurs du thème. */
function Interrupteur({ actif, desactive, onBasculer, libelle }: { actif: boolean; desactive: boolean; onBasculer: () => void; libelle: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={actif}
      aria-label={libelle}
      disabled={desactive}
      onClick={onBasculer}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        actif ? "bg-primary" : "bg-input",
      )}
    >
      <span className={cn("pointer-events-none block h-5 w-5 rounded-full bg-background shadow transition-transform", actif ? "translate-x-5" : "translate-x-0")} />
    </button>
  );
}

export function ListeClauses({ quoteId, clauses, lectureSeule }: { quoteId: string; clauses: ClauseVue[]; lectureSeule: boolean }) {
  const { enCours, lancer } = useActionContrat();

  // Sections dans l'ordre du modèle.
  const sections: { nom: string; clauses: ClauseVue[] }[] = [];
  for (const c of clauses) {
    const s = sections.find((x) => x.nom === c.section);
    if (s) s.clauses.push(c);
    else sections.push({ nom: c.section, clauses: [c] });
  }
  const retenues = clauses.filter((c) => c.inclure).length;

  const choisir = (c: ClauseVue, inclure: boolean | null) =>
    lancer(
      () => contratChoisirClause(quoteId, c.code, inclure),
      inclure === null ? `« ${c.titre} » : revenue à la règle` : `« ${c.titre} » ${inclure ? "ajoutée" : "retirée"}`,
    );

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="titre-clauses">
      <div className="space-y-1">
        <h3 id="titre-clauses" className="text-base font-semibold">Clauses</h3>
        <p className="text-sm text-muted-foreground">
          {retenues} clause{retenues > 1 ? "s" : ""} retenue{retenues > 1 ? "s" : ""} sur {clauses.length}. Les clauses obligatoires ne se retirent pas ;
          les autres sont proposées par des règles que vous pouvez contredire.
        </p>
      </div>
      <div className="space-y-2">
        {sections.map((s) => {
          const facultatives = s.clauses.filter((c) => !c.obligatoire).length;
          const n = s.clauses.filter((c) => c.inclure).length;
          return (
            <details key={s.nom} open={facultatives > 0} className="group rounded-md border">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm font-medium">
                <span>{s.nom}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {n}/{s.clauses.length} retenue{n > 1 ? "s" : ""}{facultatives ? ` · ${facultatives} facultative${facultatives > 1 ? "s" : ""}` : ""}
                </span>
              </summary>
              <ul className="divide-y border-t">
                {s.clauses.map((c) => (
                    <li key={c.code} className={cn("flex items-start gap-3 px-3 py-2.5", !c.inclure && "opacity-70")} title={c.raison}>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className={cn("text-sm font-medium", !c.inclure && "line-through decoration-muted-foreground/60")}>{c.titre}</p>
                        <Badges c={c} />
                        <p className="text-xs text-muted-foreground">{c.raison}</p>
                        {c.source === "manuel" && !c.obligatoire && !lectureSeule && (
                          <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" disabled={enCours} onClick={() => choisir(c, null)}>
                            <RotateCcw className="h-3 w-3" /> Revenir à la règle
                          </Button>
                        )}
                      </div>
                      <Interrupteur
                        actif={c.inclure}
                        desactive={c.obligatoire || lectureSeule || enCours}
                        onBasculer={() => choisir(c, !c.inclure)}
                        libelle={`${c.inclure ? "Retirer" : "Ajouter"} la clause « ${c.titre} »`}
                      />
                    </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}
