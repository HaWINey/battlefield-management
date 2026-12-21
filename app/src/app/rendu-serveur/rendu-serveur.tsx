"use client";

/**
 * Moteur du configurateur sans écran ni contrôles, piloté par le service crm-rendu3d :
 * window.__rendu.charger({ scene, choix, catalogue, ambiance? }) puis window.__rendu.rendre({ vue, photo? }).
 * Les images reviennent en base64 (PNG pour une vue, JPEG pour une image réaliste).
 */

import { useEffect, useRef } from "react";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import type { Ambiance, MoteurConfigurateur } from "@/lib/configurateur-3d/rendu/moteur";
import { completerChoix, type Choix, type ConfigScene } from "@/lib/configurateur-3d/scene/schema";

interface Charge { scene: ConfigScene; choix?: Partial<Choix> | null; catalogue: FiniCatalogueEntree[]; ambiance?: Ambiance }
interface Travail { vue: string; photo?: { echantillons?: number; delaiMaxMs?: number; largeur?: number; hauteur?: number } }

async function enBase64(b: Blob): Promise<string> {
  const octets = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}

declare global {
  interface Window { __rendu?: { charger(c: Charge): Promise<void>; rendre(t: Travail): Promise<{ type: string; base64: string }> } }
}

export function RenduServeur() {
  const hote = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let moteur: MoteurConfigurateur | null = null;
    let scene: ConfigScene | null = null;
    window.__rendu = {
      async charger(c) {
        const { MoteurConfigurateur } = await import("@/lib/configurateur-3d/rendu/moteur");
        moteur?.detruire();
        moteur = new MoteurConfigurateur(hote.current!, { catalogue: c.catalogue, realiste: true, interactif: false, occlusion: true, pixelRatioMax: 1, fond: "#f4f1ee" });
        scene = c.scene;
        moteur.setScene(c.scene, completerChoix(c.scene, c.choix ?? null));
        if (c.ambiance) moteur.setAmbiance(c.ambiance);
        await moteur.pret(20_000);
      },
      async rendre(t) {
        if (!moteur || !scene) throw new Error("Scène non chargée.");
        const v = scene.vues.find((x) => x.id === t.vue) ?? scene.vues[0];
        if (v) moteur.setVue(v, { anime: false });
        await moteur.pret(20_000);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (!t.photo) {
          const b = await moteur.capturer({ type: "image/png" });
          return { type: "image/png", base64: await enBase64(b) };
        }
        const { imageRealiste } = await import("@/lib/configurateur-3d/rendu/photo");
        const b = await imageRealiste(moteur, {
          type: "image/jpeg", qualite: 0.9,
          ...(t.photo.largeur && t.photo.hauteur ? { largeur: Math.min(1920, t.photo.largeur), hauteur: Math.min(1920, t.photo.hauteur) } : {}),
          echantillons: Math.min(2000, Math.max(16, t.photo.echantillons ?? 500)),
          delaiMaxMs: Math.min(240_000, t.photo.delaiMaxMs ?? 120_000),
        });
        return { type: "image/jpeg", base64: await enBase64(b) };
      },
    };
    return () => { moteur?.detruire(); delete window.__rendu; };
  }, []);

  return <div ref={hote} style={{ position: "fixed", inset: 0, background: "#f4f1ee" }} />;
}
