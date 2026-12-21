"use client";

/**
 * Vignettes des options : un SECOND moteur, petit et caché, photographie chaque variante des zones offertes
 * (cadrée sur sa zone), en arrière-plan, une à la fois. La vue du client n'est jamais touchée.
 * Refaites quand les finis changent (les couleurs des vignettes suivent), avec un délai. Chaque image attend les
 * fichiers du rendu réaliste (textures, modèles : 4 s au plus, déjà en cache après la vue principale).
 */

import { useEffect, useRef, useState } from "react";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { zonesClient } from "@/lib/configurateur-3d/scene/client";
import type { Choix, ConfigScene } from "@/lib/configurateur-3d/scene/schema";

const L = 288, H = 168;

export function useVignettes(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix, actif = true): Record<string, string> {
  const [images, setImages] = useState<Record<string, string>>({});
  const cleFinis = JSON.stringify([choix.finis, choix.murs ?? {}]);
  const choixRef = useRef(choix);
  choixRef.current = choix;

  useEffect(() => {
    if (!actif || typeof window === "undefined") return;
    let annule = false;
    let hote: HTMLDivElement | null = null;
    let moteur: import("@/lib/configurateur-3d/rendu/moteur").MoteurConfigurateur | null = null;
    const delai = setTimeout(async () => {
      try {
        const { MoteurConfigurateur } = await import("@/lib/configurateur-3d/rendu/moteur");
        if (annule) return;
        hote = document.createElement("div");
        Object.assign(hote.style, { position: "fixed", left: "-10000px", top: "0", width: `${L}px`, height: `${H}px`, pointerEvents: "none" });
        document.body.appendChild(hote);
        moteur = new MoteurConfigurateur(hote, { catalogue, interactif: false, pixelRatioMax: 1.5, occlusion: false });
        moteur.setScene(scene, choixRef.current);
        moteur.setMurs("auto");
        for (const z of zonesClient(scene)) {
          for (const v of z.variantes ?? []) {
            if (annule) return;
            moteur.setChoix({ variantes: { ...choixRef.current.variantes, [z.id]: v.id } }, { fondu: false });
            moteur.cadrerSur({ zone: z.id }, { anime: false });
            await moteur.pret(4000); // textures et modèles arrivés (sinon : repli procédural, sans attendre plus)
            if (annule || !moteur) return;
            const b = await moteur.capturer({ type: "image/jpeg", qualite: 0.82 });
            const url = URL.createObjectURL(b);
            if (annule) { URL.revokeObjectURL(url); return; }
            setImages((x) => { if (x[`${z.id}:${v.id}`]) URL.revokeObjectURL(x[`${z.id}:${v.id}`]); return { ...x, [`${z.id}:${v.id}`]: url }; });
            await new Promise((r) => setTimeout(r, 30)); // laisse respirer la page
          }
        }
      } catch {
        /* sans WebGL : pas de vignettes, le texte reste */
      } finally {
        moteur?.detruire(); moteur = null;
        hote?.remove(); hote = null;
      }
    }, 1500);
    return () => { annule = true; clearTimeout(delai); moteur?.detruire(); moteur = null; hote?.remove(); hote = null; };
  }, [scene, catalogue, cleFinis, actif]); // eslint-disable-line react-hooks/exhaustive-deps

  return images;
}
