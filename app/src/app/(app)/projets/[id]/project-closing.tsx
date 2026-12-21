"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BadgeCheck, BellRing, Star } from "lucide-react";
import type { ProjectStatus } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmer } from "@/components/ui/confirmation";
import { setProjetPaye, setRappelsPaiement, sendReviewRequest } from "../actions";

export function ProjectClosing({
  projectId,
  statut,
  paye,
  rappelsPaiement,
}: {
  projectId: string;
  statut: ProjectStatus;
  paye: boolean;
  rappelsPaiement: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, succes: string) {
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.error) toast.warning(r.error);
        else toast.success(succes);
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Paiement & fin de projet</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2">
            <BadgeCheck className={`h-4 w-4 ${paye ? "text-success" : "text-muted-foreground"}`} />
            {paye ? "Payé hors comptabilité ✅" : "Pas marqué payé hors comptabilité"}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(
                () => setProjetPaye(projectId, !paye),
                !paye ? "Projet marqué payé — rappels arrêtés" : "Projet marqué non payé",
              )
            }
          >
            {paye ? "Marquer non payé" : "Marquer payé"}
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Pour un projet sans facture. Avec des factures, le payé se lit dans l&apos;échéancier de facturation (onglet Argent).
        </p>

        {!paye && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <BellRing className={`h-4 w-4 ${rappelsPaiement ? "text-warning" : "text-muted-foreground"}`} />
              {rappelsPaiement ? "Rappels hebdomadaires actifs" : "Rappels de paiement"}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                run(
                  () => setRappelsPaiement(projectId, !rappelsPaiement),
                  !rappelsPaiement
                    ? "Rappels activés — texto + courriel chaque semaine jusqu'au paiement"
                    : "Rappels désactivés",
                )
              }
            >
              {rappelsPaiement ? "Désactiver" : "Activer"}
            </Button>
          </div>
        )}
        {!paye && rappelsPaiement && (
          <p className="text-xs text-muted-foreground">
            Le client reçoit un rappel amical (texto + courriel, avec le lien de sa facture,
            sans montant dans le message) chaque semaine jusqu&apos;à « Payé ».
          </p>
        )}

        <div className="border-t pt-3">
          <Button
            className="w-full"
            variant={statut === "TERMINE" ? "default" : "outline"}
            disabled={pending}
            onClick={async () => {
              // L2B-05 : confirmation avant l'envoi (le client reçoit un texto et un courriel). Une seule fois par projet.
              if (!(await confirmer({ titre: "Demander un avis Google ?", message: "Le client reçoit un texto et un courriel de remerciement avec le lien de l'avis. La demande ne part qu'une fois par projet, entre 9 h et 20 h.", action: "Envoyer" }))) return;
              run(() => sendReviewRequest(projectId), "Demande d'avis Google envoyée 🌟");
            }}
          >
            <Star className="h-4 w-4" /> Demander un avis Google
          </Button>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Texto + courriel de remerciement avec le lien « Laisser un avis » de la fiche Google (une fois par projet,
            entre 9 h et 20 h).
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
