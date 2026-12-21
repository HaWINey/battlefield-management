"use client";

import { useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Turn {
  role: "user" | "assistant";
  content: string;
}

const SUGGESTIONS = [
  "Quelles sont les 3 priorités de la semaine?",
  "Où est-ce qu'on perd de l'argent en ce moment?",
  "Comment performe le pipeline de ventes?",
  "L'équipe est-elle bien utilisée cette semaine?",
];

export function AnalystePanel({ configured }: { configured: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    if (busy) return;
    setError(null);
    setBusy(true);
    const history = turns;
    if (question) setTurns((t) => [...t, { role: "user", content: question }]);
    try {
      const res = await fetch("/api/ai/analyste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur de l'analyste");
      setTurns((t) => [...t, { role: "assistant", content: j.answer }]);
      setTimeout(() => scrollRef.current?.scrollTo({ top: 99999, behavior: "smooth" }), 50);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setInput("");
    }
  }

  if (!configured) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-primary" /> Analyste IA
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Pour activer l&apos;analyste, ajoutez <code className="rounded bg-muted px-1">OPENROUTER_API_KEY=…</code>{" "}
            dans <code className="rounded bg-muted px-1">.env</code> (clé sur openrouter.ai),
            puis redémarrez l&apos;app. Modèle configurable via{" "}
            <code className="rounded bg-muted px-1">OPENROUTER_MODEL</code>.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-primary" /> Analyste IA
        </CardTitle>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => ask("")}>
          <Sparkles className="h-4 w-4" /> Générer des insights
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {turns.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                onClick={() => ask(s)}
                className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {turns.length > 0 && (
          <div ref={scrollRef} className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
            {turns.map((t, i) => (
              <div
                key={i}
                className={cn(
                  "animate-fade-up whitespace-pre-wrap rounded-lg px-3.5 py-2.5 text-sm",
                  t.role === "user"
                    ? "ml-8 bg-primary/10 text-foreground"
                    : "mr-4 border bg-card",
                )}
              >
                {t.content}
              </div>
            ))}
          </div>
        )}

        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> L&apos;analyste consulte les chiffres…
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) ask(input.trim());
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pose une question sur la compagnie…"
            disabled={busy}
            className="h-10 flex-1 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" disabled={busy || !input.trim()} size="icon">
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
