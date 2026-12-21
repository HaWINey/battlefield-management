"use client";

import { useState } from "react";
import { Bot, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Diagnostic financier complet par l'IA (état des résultats, taxes, flux, détections). */
export function ComptablePanel({ configured }: { configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function analyser() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/comptable", { method: "POST" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur");
      setAnswer(j.answer);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Bot className="h-4 w-4 text-primary" /> Diagnostic IA des finances
        </CardTitle>
        <Button size="sm" disabled={busy || !configured} onClick={analyser}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {busy ? "Analyse…" : "Lancer le diagnostic"}
        </Button>
      </CardHeader>
      <CardContent>
        {!configured && (
          <p className="text-sm text-muted-foreground">
            Configure <code className="rounded bg-muted px-1">OPENROUTER_API_KEY</code> pour activer le diagnostic.
          </p>
        )}
        {busy && (
          <p className="text-sm text-muted-foreground">
            L&apos;IA examine l&apos;état des résultats, les taxes, le flux de trésorerie et les détections…
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {answer && (
          <div className="animate-fade-up whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm">
            {answer}
          </div>
        )}
        {!answer && !busy && configured && (
          <p className="text-sm text-muted-foreground">
            Bilan de santé complet : rentabilité, taxes à remettre, trésorerie, doublons,
            comptes clients — avec les 3 actions prioritaires de la semaine.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
