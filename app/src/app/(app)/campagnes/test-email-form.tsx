"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { envoyerTestCampagne } from "./actions";

/**
 * Envoi d'un courriel de test du brouillon à une adresse choisie. `sujet/corps/
 * estHtml` peuvent être l'état courant du formulaire d'édition (test avant même
 * d'enregistrer) ou le contenu enregistré (fiche de campagne).
 */
export function TestEmailForm({ sujet, corps, estHtml }: { sujet: string; corps: string; estHtml: boolean }) {
  const [email, setEmail] = useState("");
  const [pending, start] = useTransition();

  function envoyer() {
    start(async () => {
      const r = await envoyerTestCampagne({ email, sujet, corps, estHtml });
      if (r.ok) toast.success(`Courriel de test envoyé à ${email}`);
      else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="email"
        placeholder="votre@courriel.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="h-9 w-56"
        onKeyDown={(e) => { if (e.key === "Enter" && email.trim()) { e.preventDefault(); envoyer(); } }}
      />
      <Button variant="outline" size="sm" disabled={pending || !email.trim() || !sujet.trim() || !corps.trim()} onClick={envoyer}>
        <Send className="h-4 w-4" /> {pending ? "Envoi…" : "Envoyer un test"}
      </Button>
    </div>
  );
}
