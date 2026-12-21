"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Bouton « Imprimer / PDF » du bon de commande (PDF depuis le navigateur). */
export function BoutonImprimer() {
  return (
    <Button type="button" size="sm" variant="outline" className="print:hidden" onClick={() => window.print()}>
      <Printer className="h-4 w-4" /> Imprimer ou enregistrer en PDF
    </Button>
  );
}
