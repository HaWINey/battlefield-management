"use client";
/**
 * Plan 22 — bouton « Valider le contrat » de l'onglet Contrat. Désactivé tant qu'il manque une donnée ou qu'une
 * garantie n'est pas confirmée (la liste `manquants` du serveur couvre les deux) ; la raison est dite à côté.
 */
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { contratValider } from "../../contrat-actions";
import { useActionContrat } from "./utiliser-action";

export function BoutonValider({ quoteId, manquants, dejaValide }: { quoteId: string; manquants: string[]; dejaValide: boolean }) {
  const { enCours, lancer } = useActionContrat();
  const bloque = manquants.length > 0;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Button
        type="button"
        disabled={bloque || enCours || dejaValide}
        onClick={() =>
          lancer(
            () => contratValider(quoteId),
            (r) => ("pdfRefait" in r && r.pdfRefait ? "Contrat validé. Le PDF de soumission a été refait avec la garantie choisie." : "Contrat validé."),
          )
        }
      >
        <ShieldCheck className="h-4 w-4" /> {enCours ? "Validation…" : dejaValide ? "Contrat validé" : "Valider le contrat"}
      </Button>
      {bloque && !dejaValide && (
        <p className="text-sm text-muted-foreground">
          Impossible de valider : {manquants.length} point{manquants.length > 1 ? "s" : ""} à régler (voir l&apos;encadré ci-dessus).
        </p>
      )}
    </div>
  );
}
