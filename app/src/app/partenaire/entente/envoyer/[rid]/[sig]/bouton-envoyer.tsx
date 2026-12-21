"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { envoyerEntenteDepuisLien, type ResultatEnvoi } from "../../actions";

/** Un seul gros bouton (pouce sur téléphone) → action serveur, puis le résultat. */
export function BoutonEnvoyer({ rid, sig }: { rid: string; sig: string }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ResultatEnvoi | null>(null);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      setRes(await envoyerEntenteDepuisLien(rid, sig));
    } catch {
      setRes({ ok: false, erreur: "Connexion impossible. Réessaie dans un instant." });
    } finally {
      setBusy(false);
    }
  }

  if (res?.ok) {
    return (
      <div data-envoi="ok" className="flex items-start gap-3 rounded-xl bg-emerald-50 p-5 text-base text-emerald-900">
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />
        <p>
          <strong>Entente {res.deja ? "renvoyée" : "envoyée"}!</strong> Le courriel est parti à{" "}
          <span className="break-all font-semibold">{res.courriel}</span>. La signature apparaîtra dans ta liste du matin.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={envoyer} className="space-y-3">
      {res && !res.ok && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm font-medium text-destructive">
          {res.erreur}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="inline-flex h-16 w-full items-center justify-center gap-2 rounded-xl bg-primary text-lg font-bold text-primary-foreground shadow-md transition-all hover:bg-primary/90 active:scale-[0.99] disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
        {busy ? "Envoi en cours…" : "✅ Envoyer l'entente"}
      </button>
    </form>
  );
}
