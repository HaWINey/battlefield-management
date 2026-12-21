"use client";

import { useRef, useState } from "react";
import { Bot, Loader2, Megaphone, Palette, PenLine, Send, Sparkles, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type MarketingRole = "pub" | "contenu" | "marque" | "analyste";

interface Turn {
  role: "user" | "assistant";
  content: string;
}

const ROLES: { id: MarketingRole; label: string; icon: typeof Bot }[] = [
  { id: "analyste", label: "Analyste", icon: TrendingUp },
  { id: "pub", label: "Stratège pub", icon: Megaphone },
  { id: "contenu", label: "Contenu", icon: PenLine },
  { id: "marque", label: "Marque", icon: Palette },
];

const SUGGESTIONS: Record<MarketingRole, string[]> = {
  analyste: [
    "Quel est mon coût par lead par plateforme?",
    "Quelles sources de leads convertissent le mieux?",
    "Quelles sont les 3 actions marketing de la semaine?",
  ],
  pub: [
    "Propose une campagne Meta pour le pavé uni ce printemps",
    "Écris 5 variantes d'annonce Google pour l'excavation",
    "Comment répartir 1 500 $/mois entre Meta et Google?",
  ],
  contenu: [
    "Propose un calendrier de contenu pour 2 semaines",
    "Écris un post avant/après pour un projet récent",
    "Donne 10 idées de publications pour l'automne",
  ],
  marque: [
    "Évalue la cohérence de notre marque",
    "Propose un slogan pour {nom}",
    "Rédige nos lignes directrices de ton de voix",
  ],
};

export function MarketingIaPanel({ configured, nomEntreprise }: { configured: boolean; nomEntreprise: string }) {
  const [aiRole, setAiRole] = useState<MarketingRole>("analyste");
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
      const res = await fetch("/api/ai/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: aiRole, question, history }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur de l'assistant marketing");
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
            <Bot className="h-4 w-4 text-primary" /> Assistants marketing IA
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Pour activer les assistants, ajoutez{" "}
            <code className="rounded bg-muted px-1">OPENROUTER_API_KEY=…</code> dans{" "}
            <code className="rounded bg-muted px-1">.env</code>, puis redémarrez l&apos;app.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-primary" /> Assistants marketing IA
        </CardTitle>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => ask("")}>
          <Sparkles className="h-4 w-4" /> Générer
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {ROLES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              onClick={() => {
                setAiRole(id);
                setTurns([]);
                setError(null);
              }}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
                aiRole === id
                  ? "border-primary/50 bg-primary/10 font-medium text-foreground"
                  : "text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>

        {turns.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS[aiRole].map((g) => g.replace("{nom}", nomEntreprise)).map((s) => (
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
                  t.role === "user" ? "ml-8 bg-primary/10 text-foreground" : "mr-4 border bg-card",
                )}
              >
                {t.content}
              </div>
            ))}
          </div>
        )}

        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> L&apos;assistant prépare sa réponse…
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
            placeholder={`Question pour le rôle « ${ROLES.find((r) => r.id === aiRole)?.label} »…`}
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
