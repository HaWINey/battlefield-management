"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Sparkles, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { analyserCampagne, appliquerRelanceSuggeree } from "../actions";

export interface AnalyseAffichee {
  verdict: string;
  constats: string[];
  recommandations: string[];
  relanceSuggestion?: { sujet: string; corps: string } | null;
}

export function CampagneAnalyse({
  campagneId,
  analyse,
  analyseAt,
  relanceModifiable,
}: {
  campagneId: string;
  analyse: AnalyseAffichee | null;
  analyseAt: string | null;
  relanceModifiable: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [enAnalyse, setEnAnalyse] = useState(false);

  async function lancerAnalyse() {
    setEnAnalyse(true);
    try {
      const r = await analyserCampagne(campagneId);
      if (r.ok) {
        toast.success("Analyse terminée");
        router.refresh();
      } else toast.error(r.error ?? "Erreur IA");
    } finally {
      setEnAnalyse(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> Analyse IA
          </span>
          <Button variant="outline" size="sm" onClick={lancerAnalyse} disabled={enAnalyse}>
            {enAnalyse ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {enAnalyse ? "Analyse…" : analyse ? "Réanalyser" : "Analyser la performance"}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!analyse ? (
          <p className="text-muted-foreground">
            L&apos;IA croise les envois avec les retombées CRM (soumissions, RDV, activités des
            destinataires depuis le lancement), juge l&apos;atteinte de l&apos;objectif et propose des
            ajustements — y compris une relance réajustée si elle n&apos;est pas encore partie.
          </p>
        ) : (
          <>
            <p className="rounded-md border bg-primary/5 p-3 font-medium">
              {analyse.verdict}
            </p>
            <div>
              <p className="mb-1 font-medium">Constats</p>
              <ul className="list-disc space-y-1 pl-5">
                {analyse.constats.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 font-medium">Recommandations</p>
              <ul className="list-disc space-y-1 pl-5">
                {analyse.recommandations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
            {analyse.relanceSuggestion && (
              <div className="space-y-2 rounded-md border border-dashed border-primary/40 bg-primary/5 p-3">
                <p className="font-medium">Relance réajustée proposée</p>
                <p>
                  <span className="text-muted-foreground">Sujet :</span>{" "}
                  <strong>{analyse.relanceSuggestion.sujet}</strong>
                </p>
                <p className="whitespace-pre-wrap rounded-md border bg-background p-2 text-xs">
                  {analyse.relanceSuggestion.corps}
                </p>
                {relanceModifiable ? (
                  <Button
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await appliquerRelanceSuggeree(campagneId);
                        if (r.ok) {
                          toast.success("Relance mise à jour — c'est cette version qui partira.");
                          router.refresh();
                        } else toast.error(r.error ?? "Erreur");
                      })
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" /> Utiliser cette relance
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    La relance est déjà partie — cette suggestion servira pour la prochaine campagne.
                  </p>
                )}
              </div>
            )}
            {analyseAt && (
              <p className="text-xs text-muted-foreground">Analysée le {analyseAt}</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
