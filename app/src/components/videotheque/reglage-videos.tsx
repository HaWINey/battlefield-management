"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reglerVideosDossier } from "@/app/(app)/agenda/videotheque-actions";

/**
 * Réglage vidéo d'une fiche (phase 3 VID) : vidéos automatiques oui / non (projet : réglage du CLIENT) et type imposé
 * (intérieur / extérieur / déduit). Rien n'est envoyé.
 */
export function ReglageVideos({ projectId, leadId, videosAuto, typeForce, raisonType }: { projectId: string | null; leadId: string | null; videosAuto: boolean; typeForce: "INTERIEUR" | "EXTERIEUR" | null; raisonType: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const regler = (r: { videosAuto?: boolean; typeForce?: string }) =>
    start(async () => {
      setErreur(null);
      const out = await reglerVideosDossier({ projectId, leadId }, r);
      if (!out.ok) setErreur(out.error ?? "Erreur");
      else router.refresh();
    });
  return (
    <div className="space-y-2 rounded-md border p-2 text-xs">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={videosAuto} disabled={pending} onChange={(e) => regler({ videosAuto: e.target.checked })} />
        Vidéos automatiques {projectId ? "pour ce client" : "pour ce lead"}
        {!videosAuto && <span className="text-muted-foreground">(aucune vidéo ne part toute seule ; l&apos;envoi manuel reste possible)</span>}
      </label>
      <label className="flex flex-wrap items-center gap-2">
        Type de projet :
        <select className="rounded-md border border-input bg-background px-2 py-1" value={typeForce ?? ""} disabled={pending} onChange={(e) => regler({ typeForce: e.target.value })} aria-label="Type de projet pour les vidéos">
          <option value="">Déduit du dossier</option>
          <option value="INTERIEUR">Intérieur</option>
          <option value="EXTERIEUR">Terrassement / extérieur</option>
        </select>
        <span className="text-muted-foreground">({raisonType})</span>
      </label>
      {erreur && <p className="text-destructive">{erreur}</p>}
    </div>
  );
}
