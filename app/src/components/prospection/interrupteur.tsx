"use client";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { reglerProspection } from "@/app/(app)/referencement/actions";
import type { DomaineProspection } from "@/lib/prospection/pause";

/** Bouton ADMIN du bandeau de prospection (L2A-41) : rouvrir demande une confirmation (décision de l'admin en vigueur). */
export function InterrupteurProspection({ domaine, enPause }: { domaine: DomaineProspection; enPause: boolean }) {
  const [enCours, demarrer] = useTransition();
  const basculer = async () => {
    if (enPause && !(await confirmer("Rouvrir la prospection ? De nouveaux contacts pourront être importés et contactés."))) return;
    demarrer(async () => {
      const r = await reglerProspection(domaine, enPause);
      if (r.ok) toast.success(enPause ? "Prospection rouverte" : "Prospection en pause");
      else toast.error(r.error ?? "Erreur");
    });
  };
  return (
    <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={basculer}>
      {enPause ? "Rouvrir" : "Mettre en pause"}
    </Button>
  );
}
