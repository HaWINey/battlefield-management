"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useAccueil } from "@/components/accueil-role";

/**
 * Erreur dans une page du CRM : le menu reste en place, la page propose de réessayer. Le détail technique n'est
 * jamais montré (Next ne transmet au navigateur qu'un identifiant, `digest`, à retrouver dans le journal du serveur).
 * « Retour à l'accueil » mène à l'accueil du rôle (L3-02 : Ma journée pour le terrain, Projets pour un chargé de projet).
 */
export default function ErreurPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const accueil = useAccueil();
  useEffect(() => {
    // Trace dans la console du navigateur seulement : le serveur a déjà journalisé l'erreur.
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
      <h1 className="text-xl font-semibold">Cette page n'a pas pu s'afficher</h1>
      <p className="text-sm text-muted-foreground">
        Une erreur est survenue. Vos données ne sont pas touchées. Réessayez ; si le problème revient, notez le code ci-dessous.
      </p>
      {error.digest ? <p className="font-mono text-xs text-muted-foreground">Code : {error.digest}</p> : null}
      <div className="flex gap-2">
        <Button onClick={() => reset()}>Réessayer</Button>
        <Button variant="outline" asChild>
          <Link href={accueil}>Retour à l'accueil</Link>
        </Button>
      </div>
    </div>
  );
}
