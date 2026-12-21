"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { rattacherFicheAuProjet } from "@/app/(app)/fiches/croquis-actions";
import { rattacherPlancheProjet } from "@/app/(app)/fiches/planches-actions";

/**
 * Petit sélecteur « Dossier » d'une fiche de mesures ou d'une planche (lot 5b) : montré seulement quand le client a
 * plusieurs dossiers. Le choix range l'élément dans la barre d'étapes du bon projet.
 */
export function ChoixProjetDossier({ type, id, projectId, projets }: { type: "fiche" | "planche"; id: string; projectId: string | null; projets: { id: string; nom: string }[] }) {
  const router = useRouter();
  const [valeur, setValeur] = useState(projectId ?? "");
  const [enCours, setEnCours] = useState(false);

  async function changer(v: string) {
    const avant = valeur;
    setValeur(v);
    setEnCours(true);
    const r = type === "fiche" ? await rattacherFicheAuProjet(id, v || null) : await rattacherPlancheProjet(id, v || null);
    setEnCours(false);
    if (!r.ok) {
      setValeur(avant);
      toast.error(("error" in r && r.error) || "Erreur");
      return;
    }
    router.refresh();
  }

  return (
    <select
      aria-label="Dossier (projet)"
      title="Dossier (projet)"
      data-choix-dossier={type}
      className="h-7 max-w-[11rem] rounded-md border bg-background px-1 text-xs"
      value={valeur}
      disabled={enCours}
      onChange={(e) => changer(e.target.value)}
    >
      <option value="">Sans projet</option>
      {projets.map((p) => (
        <option key={p.id} value={p.id}>{p.nom}</option>
      ))}
    </select>
  );
}
