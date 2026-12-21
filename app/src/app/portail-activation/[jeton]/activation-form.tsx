"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { choisirMotDePasse } from "./actions";

export function ActivationForm({ jeton }: { jeton: string }) {
  const [mdp, setMdp] = useState("");
  const [conf, setConf] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const [enCours, demarrer] = useTransition();

  if (fait) {
    return (
      <div className="space-y-3 text-sm" data-activation-reussie>
        <p>C&apos;est fait. Vous pouvez maintenant vous connecter avec votre courriel et ce mot de passe.</p>
        <Button asChild><Link href="/login">Me connecter</Link></Button>
      </div>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setErreur(null);
        demarrer(async () => {
          const r = await choisirMotDePasse(jeton, mdp, conf);
          if (r.ok) setFait(true);
          else setErreur(r.error ?? "Impossible pour le moment.");
        });
      }}
      data-form-activation
    >
      <div className="space-y-1"><Label htmlFor="mdp">Mot de passe</Label><Input id="mdp" type="password" autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="conf">Confirmer</Label><Input id="conf" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} required /></div>
      {erreur && <p className="text-sm text-destructive" data-erreur-activation>{erreur}</p>}
      <Button type="submit" disabled={enCours} className="w-full">{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Enregistrer mon mot de passe</Button>
    </form>
  );
}
