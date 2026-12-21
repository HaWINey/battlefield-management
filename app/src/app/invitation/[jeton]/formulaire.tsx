"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { accepterInvitationConnecte, accepterInvitationPublique } from "./actions";

export function FormulaireInvitation({ jeton }: { jeton: string }) {
  const [mdp, setMdp] = useState("");
  const [conf, setConf] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setErreur(null);
        demarrer(async () => {
          const r = await accepterInvitationPublique(jeton, mdp, conf);
          if (r.ok) router.replace("/login");
          else setErreur(r.error ?? "Impossible pour le moment.");
        });
      }}
      data-form-invitation
    >
      <div className="space-y-1"><Label htmlFor="mdp">Mot de passe</Label><Input id="mdp" type="password" autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="conf">Confirmer</Label><Input id="conf" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} required /></div>
      {erreur && <p className="text-sm text-destructive" data-erreur-invitation>{erreur}</p>}
      <Button type="submit" disabled={enCours} className="w-full">{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Enregistrer mon mot de passe</Button>
    </form>
  );
}

/** Compte existant connecté : un bouton pour accepter (aucun mot de passe). */
export function AccepterInvitation({ jeton }: { jeton: string }) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  if (fait) return <p className="text-sm" data-invitation-acceptee>Invitation acceptée. Choisissez « {fait} » dans le sélecteur d&apos;organisation du CRM.</p>;
  return (
    <div className="space-y-3" data-accepter-invitation>
      {erreur && <p className="text-sm text-destructive" data-erreur-invitation>{erreur}</p>}
      <Button
        type="button"
        disabled={enCours}
        className="w-full"
        onClick={() => {
          setErreur(null);
          demarrer(async () => {
            const r = await accepterInvitationConnecte(jeton);
            if (r.ok) setFait(r.organisation ?? "");
            else setErreur(r.error ?? "Impossible pour le moment.");
          });
        }}
      >
        {enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Accepter l&apos;invitation
      </Button>
    </div>
  );
}
