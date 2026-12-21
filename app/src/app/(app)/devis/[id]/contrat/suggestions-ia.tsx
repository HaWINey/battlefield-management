"use client";
/**
 * Plan 22 — bloc « Suggestion IA » de l'onglet Contrat (drapeau « contrat_ia ») : l'IA propose d'activer ou de
 * désactiver des clauses EXISTANTES. Rien ne s'applique tout seul : l'équipe clique « Appliquer ».
 */
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { contratChoisirClause, contratSuggestionsIa } from "../../contrat-actions";
import type { SuggestionVue } from "./types";
import { useActionContrat } from "./utiliser-action";

export function SuggestionsIa({ quoteId, suggestions, dejaDemandees }: { quoteId: string; suggestions: SuggestionVue[]; dejaDemandees: boolean }) {
  const { enCours, lancer } = useActionContrat();

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-4" aria-labelledby="titre-suggestions-ia">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="titre-suggestions-ia" className="flex items-center gap-1.5 text-base font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> Suggestion IA
          </h3>
          <p className="text-sm text-muted-foreground">L&apos;IA relit la soumission et signale les clauses qu&apos;elle activerait ou retirerait. Rien ne s&apos;applique sans votre clic.</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={enCours} onClick={() => lancer(() => contratSuggestionsIa(quoteId), "Suggestions reçues")}>
          <Sparkles className="h-4 w-4" /> {enCours ? "Analyse…" : dejaDemandees ? "Demander de nouveau" : "Demander des suggestions"}
        </Button>
      </div>

      {dejaDemandees && suggestions.length === 0 && <p className="text-sm text-muted-foreground">Aucune suggestion : l&apos;IA garderait les clauses telles que proposées.</p>}

      {suggestions.length > 0 && (
        <ul className="space-y-2">
          {suggestions.map((s) => (
            <li key={s.code} className="space-y-1.5 rounded-md border p-3 text-sm">
              <p className="font-medium">
                {s.titre} <span className="text-xs font-normal text-muted-foreground">({s.code})</span>
              </p>
              <p>
                Proposition : <strong>{s.action === "activer" ? "activer la clause" : "désactiver la clause"}</strong>
              </p>
              <p className="text-muted-foreground">{s.justification}</p>
              {s.appliquee ? (
                <p className="flex items-center gap-1 text-xs text-muted-foreground"><Check className="h-3 w-3" /> Déjà dans cet état</p>
              ) : (
                <Button
                  type="button" size="sm" disabled={enCours}
                  onClick={() => lancer(() => contratChoisirClause(quoteId, s.code, s.action === "activer"), `Suggestion appliquée : « ${s.titre} » ${s.action === "activer" ? "ajoutée" : "retirée"}`)}
                >
                  Appliquer
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
