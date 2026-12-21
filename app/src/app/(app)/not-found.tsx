"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useAccueil } from "@/components/accueil-role";

/** Fiche ou page introuvable dans le CRM (notFound()) : le menu reste en place ; retour à l'accueil du rôle (L3-02). */
export default function Introuvable() {
  const accueil = useAccueil();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
      <h1 className="text-xl font-semibold">Introuvable</h1>
      <p className="text-sm text-muted-foreground">
        Cette fiche n'existe pas, a été supprimée, ou appartient à une autre entreprise.
      </p>
      <Button variant="outline" asChild>
        <Link href={accueil}>Retour à l'accueil</Link>
      </Button>
    </div>
  );
}
