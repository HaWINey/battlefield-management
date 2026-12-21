"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Resultat = { ok: boolean; error?: string };

/** Bouton d'action avec confirmation intégrée (pas de confirm() : bloqué dans certains navigateurs). */
export function BoutonInfolettre({
  libelle,
  action,
  confirmation,
  succes,
  variante = "outline",
}: {
  libelle: string;
  action: () => Promise<Resultat>;
  confirmation?: string;
  succes?: string;
  variante?: "default" | "outline" | "destructive" | "secondary";
}) {
  const [enCours, demarrer] = useTransition();
  const [aConfirmer, setAConfirmer] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const lancer = () =>
    demarrer(async () => {
      setAConfirmer(false);
      setMessage(null);
      try {
        const r = await action();
        setMessage(r.ok ? (succes ? { ok: true, texte: succes } : null) : { ok: false, texte: r.error ?? "Une erreur est survenue." });
      } catch {
        setMessage({ ok: false, texte: "Connexion impossible. Réessayez dans un instant." });
      }
    });

  return (
    <div className="space-y-1.5">
      {aConfirmer ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm">
          <span>{confirmation}</span>
          <Button size="sm" variant={variante === "destructive" ? "destructive" : "default"} onClick={lancer}>
            Confirmer
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAConfirmer(false)}>
            Annuler
          </Button>
        </div>
      ) : (
        <Button size="sm" variant={variante} disabled={enCours} onClick={() => (confirmation ? setAConfirmer(true) : lancer())}>
          {enCours && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {libelle}
        </Button>
      )}
      {message && <p className={message.ok ? "text-xs text-success" : "text-xs text-destructive"}>{message.texte}</p>}
    </div>
  );
}
