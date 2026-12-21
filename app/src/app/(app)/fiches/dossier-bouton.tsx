"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CLE_UNITE_MEMORISEE, uniteDepuisMemoire } from "@/lib/fiches/unites";
import type { SceneADessiner, VueCapturee } from "./vues-3d-hors-ecran";

/**
 * « Dossier de plans (PDF) » : fabriqué à la demande par le serveur et téléchargé directement
 * (rien n'est stocké). Unité : celle choisie dans les fiches, mémorisée par ce navigateur.
 *
 * En deux passes : (1) le serveur donne les scènes 3D de chaque page de plan ; le navigateur les
 * dessine HORS ÉCRAN (three.js chargé seulement à ce moment) ; (2) le serveur assemble le PDF avec
 * ces vues. Si la 3D ne donne rien, le dossier part quand même avec les plans seuls.
 */
export function DossierBouton({ cible, nbFiches }: { cible: { leadId: string } | { clientId: string }; nbFiches: number }) {
  const [etape, setEtape] = useState<string | null>(null);
  const desactive = nbFiches === 0 || etape !== null;

  async function telecharger() {
    setEtape("Préparation…");
    try {
      let unite = "cm";
      try { unite = uniteDepuisMemoire(window.localStorage.getItem(CLE_UNITE_MEMORISEE)); } catch { /* cm */ }

      // 1. Les scènes 3D (construites par le serveur) — un échec ici n'empêche pas le dossier.
      let vues: VueCapturee[] = [];
      let pages: SceneADessiner[] = [];
      try {
        const rs = await fetch("/api/fiches/dossier", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...cible, unite, etape: "scenes" }),
        });
        if (rs.ok) pages = ((await rs.json()) as { pages: SceneADessiner[] }).pages ?? [];
      } catch { /* plans seuls */ }

      // 2. Les vues 3D, dessinées hors écran (three.js chargé ICI seulement, au clic).
      if (pages.length) {
        try {
          const { dessinerVues3d } = await import("./vues-3d-hors-ecran");
          vues = await dessinerVues3d(pages, (enCours, total) => setEtape(`Vues 3D ${enCours}/${total}…`));
        } catch { vues = []; }
        if (!vues.length) toast.info("Vues 3D non disponibles sur cet appareil, le dossier contient les plans.");
      }

      // 3. Le PDF.
      setEtape("Assemblage du PDF…");
      const r = await fetch("/api/fiches/dossier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...cible, unite, etape: "pdf", ...(vues.length ? { vues } : {}) }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        toast.error(e.error ?? "Impossible de générer le dossier.");
        return;
      }
      const nom = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "Dossier_de_plans.pdf";
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: nom });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error("Pas de connexion — réessayez.");
    } finally {
      setEtape(null);
    }
  }

  return (
    <Button
      type="button" size="sm" variant="outline" disabled={desactive} onClick={telecharger}
      title={nbFiches === 0 ? "Aucune fiche de mesures" : "Plans cotés et vues 3D de chaque pièce et variante — sans prix"}
    >
      {etape ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
      {etape ?? "Dossier de plans (PDF)"}
    </Button>
  );
}
