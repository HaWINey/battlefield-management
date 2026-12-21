"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { lancerAnalyse, relancerDocumentAction, reprendreAnalyse } from "../actions";
import { supprimerLotAction } from "../actions-donnees";
import { confirmer } from "@/components/ui/confirmation";

export function BoutonLancer({ importId, desactive }: { importId: string; desactive: boolean }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button type="button" disabled={desactive || attente} onClick={() => demarrer(async () => {
      const r = await lancerAnalyse(importId);
      if (r.ok) { toast.success("Analyse confirmée."); router.refresh(); } else toast.error(r.error ?? "Erreur");
    })}>Lancer l&apos;analyse</Button>
  );
}

export function BoutonSupprimer({ importId }: { importId: string }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button type="button" variant="outline" disabled={attente} onClick={async () => {
      if (!(await confirmer("Supprimer ce lot, ses fichiers originaux et tout ce qui en a été extrait ?"))) return;
      demarrer(async () => {
        const r = await supprimerLotAction(importId);
        if (r.ok) router.push("/estimations/historique"); else toast.error(r.error ?? "Erreur");
      });
    }}>Supprimer le lot</Button>
  );
}

export function BoutonReprendre({ importId }: { importId: string }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button type="button" size="sm" disabled={attente} onClick={() => demarrer(async () => {
      const r = await reprendreAnalyse(importId);
      if (r.ok) { toast.success("Analyse reprise."); router.refresh(); } else toast.error(r.error ?? "Erreur");
    })}>Reprendre l&apos;analyse</Button>
  );
}

export function BoutonRelancer({ documentId }: { documentId: string }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <button type="button" className="text-xs font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50" disabled={attente} onClick={async () => {
      if (!(await confirmer("Relancer l'extraction de ce document ? Ses pages sont comptées de nouveau dans votre enveloppe."))) return;
      demarrer(async () => {
        const r = await relancerDocumentAction(documentId);
        if (r.ok) { toast.success("Document relancé."); router.refresh(); } else toast.error(r.error ?? "Erreur");
      });
    }}>Relancer</button>
  );
}

/** Pendant l'analyse : la page se rafraîchit seule (toutes les 10 s). */
export function RafraichirPendantAnalyse({ actif }: { actif: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!actif) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [actif, router]);
  return null;
}
