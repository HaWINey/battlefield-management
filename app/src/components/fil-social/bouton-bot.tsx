"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, BotOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { basculerBotConversation } from "./actions";

export function BoutonBot({ conversationId, actif, chemin }: { conversationId: string; actif: boolean; chemin: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const basculer = () =>
    start(async () => {
      setErreur(null);
      const r = await basculerBotConversation(conversationId, !actif, chemin);
      if (r.ok) router.refresh();
      else setErreur(r.error ?? "Erreur");
    });
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant={actif ? "outline" : "secondary"} onClick={basculer} disabled={pending} className="gap-1.5">
        {actif ? <BotOff className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
        {actif ? "Arrêter le bot" : "Remettre le bot"}
      </Button>
      {erreur && <span className="text-xs text-destructive">{erreur}</span>}
    </div>
  );
}
