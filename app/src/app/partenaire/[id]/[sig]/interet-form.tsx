"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { confirmerInteret } from "../../actions";

export function InteretForm({ id, sig, dejaConfirme }: { id: string; sig: string; dejaConfirme: boolean }) {
  const [message, setMessage] = useState("");
  const [telephone, setTelephone] = useState("");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(false);

  if (fait || dejaConfirme) {
    return (
      <div data-interet="confirme" className="flex items-start gap-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
        <p>
          {fait ? "C'est noté, merci!" : "Votre intérêt est déjà noté, merci!"} Nous vous contacterons sous peu. Vous
          ne recevrez plus de relances automatiques.
        </p>
      </div>
    );
  }

  async function envoyer() {
    setBusy(true);
    setErreur(null);
    try {
      const r = await confirmerInteret(id, sig, message, telephone);
      if (r.ok) setFait(true);
      else setErreur(r.error ?? "Une erreur est survenue.");
    } catch {
      setErreur("Connexion impossible. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="telephone">Téléphone (facultatif)</Label>
        <Input id="telephone" type="tel" autoComplete="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} maxLength={40} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="message">Un mot pour nous (facultatif)</Label>
        <Textarea id="message" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} placeholder="Ex. : meilleur moment pour vous joindre, type de projets…" />
      </div>
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
      <Button data-interet="confirmer" className="w-full" size="lg" disabled={busy} onClick={envoyer}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Oui, ça m&apos;intéresse
      </Button>
    </div>
  );
}
