"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changerMonMotDePasse } from "../actions";

export function ChangerMotDePasse() {
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [conf, setConf] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const [enCours, demarrer] = useTransition();
  return (
    <form
      className="max-w-sm space-y-3"
      data-form-mot-de-passe
      onSubmit={(e) => {
        e.preventDefault();
        setErreur(null);
        setFait(false);
        demarrer(async () => {
          const r = await changerMonMotDePasse(actuel, nouveau, conf);
          if (r.ok) {
            setFait(true);
            setActuel("");
            setNouveau("");
            setConf("");
          } else setErreur(r.error ?? "Impossible pour le moment.");
        });
      }}
    >
      <div className="space-y-1"><Label htmlFor="mdp-actuel">Mot de passe actuel</Label><Input id="mdp-actuel" type="password" autoComplete="current-password" value={actuel} onChange={(e) => setActuel(e.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="mdp-nouveau">Nouveau mot de passe (12 caractères au moins)</Label><Input id="mdp-nouveau" type="password" autoComplete="new-password" value={nouveau} onChange={(e) => setNouveau(e.target.value)} required minLength={12} /></div>
      <div className="space-y-1"><Label htmlFor="mdp-conf">Confirmer le nouveau mot de passe</Label><Input id="mdp-conf" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} required /></div>
      {erreur && <p className="text-sm text-destructive" data-erreur-mot-de-passe>{erreur}</p>}
      {fait && <p className="text-sm text-emerald-700" data-mot-de-passe-change>Mot de passe changé. Utilisez-le à votre prochaine connexion.</p>}
      <Button type="submit" disabled={enCours}>{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Changer le mot de passe</Button>
    </form>
  );
}
