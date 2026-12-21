"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { repondreConversationSociale } from "./actions";

export function RepondreSocial({ conversationId, inboxId, canal, chemin, horsFenetre }: { conversationId: string; inboxId: string; canal: string; chemin: string; horsFenetre: boolean }) {
  const router = useRouter();
  const [texte, setTexte] = useState("");
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const envoyer = () =>
    start(async () => {
      setErreur(null);
      const r = await repondreConversationSociale(conversationId, inboxId, texte, chemin);
      if (r.ok) {
        setTexte("");
        router.refresh();
      } else setErreur(("error" in r && r.error) || "Erreur");
    });
  return (
    <div className="space-y-2 border-t pt-3">
      {horsFenetre && (
        <p className="text-xs text-warning">
          Dernier message du client il y a plus de 24 h : {canal} risque de refuser l'envoi (règle de Meta).
        </p>
      )}
      <Textarea
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        placeholder={`Répondre sur ${canal}… (signé « Exemple », jamais de prix)`}
        rows={3}
        maxLength={980}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && texte.trim()) envoyer();
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-destructive">{erreur}</span>
        <Button size="sm" onClick={envoyer} disabled={pending || !texte.trim()} className="gap-1.5">
          <Send className="h-3.5 w-3.5" /> Envoyer sur {canal}
        </Button>
      </div>
    </div>
  );
}
